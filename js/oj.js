/* ============================================================
   远程判题（代提交）—— 前端
   ------------------------------------------------------------
   浏览器**无法**带你的 OJ cookie 访问别的网站（CORS + Cookie 同源策略），
   所以提交必须经过 supabase/functions/oj-proxy 转发。
   转发函数**不保存**任何凭据（见那个文件的说明）。

   ---------- 凭据存在哪、怎么取 ----------
   凭据（cookie 串）存在**你自己的浏览器** localStorage 里，不上传服务器存储。
   取的方法写在界面上：登录目标 OJ → F12 → 复制 cookie。
   这是唯一需要你手动做一次的事。

   ---------- 为什么要先勾选"我已知悉" ----------
   平台可能认为自动化提交违反其服务条款，后果（限流、封号）由用户承担。
   不做确认就提交，等于我们替你做了这个决定 —— 那不该由我们来做。
   ============================================================ */
(function (root) {
  'use strict';
  var Code = root.Code || (root.Code = {});
  var U = Code.util || {};

  var SUPPORTED = [
    { id: 'codeforces', name: 'Codeforces', langs: [
      { id: '54', name: 'GNU G++17' }, { id: '61', name: 'GNU G++20' },
      { id: '50', name: 'GNU C11' }, { id: '31', name: 'Python 3' }] }
  ];

  /* ---------- 后端地址：和账号/云盘同一个项目 ----------
     这里曾经写死读 `Code.SUPABASE_URL`，而全仓库**从没人给它赋过值** ——
     于是 PROXY 变成相对路径 /functions/v1/oj-proxy，落到 github.io 根下 404，
     apikey 也是空串：UI、凭据加密、两个 Edge Function、三份 SQL 全写了，
     前端到后端的这根线却从来没接上。
     现在统一从 cloud.js 取（用户在「设置」里改后端时这里也跟着走），
     仍保留 Code.SUPABASE_URL / SUPABASE_KEY 作为外部注入的覆盖口。 */
  function baseUrl() {
    try { if (Code.cloud && Code.cloud.endpoint) return Code.cloud.endpoint() || ''; } catch (e) { }
    return Code.SUPABASE_URL || '';
  }
  function apiKey() {
    try { if (Code.cloud && Code.cloud.apiKey) return Code.cloud.apiKey() || ''; } catch (e) { }
    return Code.SUPABASE_KEY || '';
  }
  function fnUrl(name) { var b = baseUrl(); return b ? b + '/functions/v1/' + name : ''; }


  /* ⚠⚠ 统一令牌来源（红队 R3-01 / R4-03）
     ------------------------------------------------------------
     修之前，同一个文件里有**两套**取令牌的写法：
       · serverGet / serverSet 用 `Code.auth.token()` ——
         而 Code.auth 在本仓库**根本没有定义**，
         于是这个表达式恒为假，悄悄回退成 anon key；
       · post() 直接用 `Code.SUPABASE_KEY` —— 同样是 anon key。

     两套写法殊途同归：**全都只传了 anon key，从没传过用户令牌**。
     而本系统的真实身份是自建会话（js/cloud.js 的
     CHAT_TOKEN_KEY='wxlg_sb_token'，走 x-session 头）。
     anon key 不是任何人的身份 → 服务端必然判"登录态无效"。

     真正的令牌一直就在仓库里：Code.cloud.token()。
     这里统一成一个函数，三处调用共用 ——
     不共用的话，"同一文件两套身份"这类问题还会再犯。 */
  function userToken() {
    try { if (Code.cloud && Code.cloud.token) return Code.cloud.token() || ''; } catch (e) { }
    try { if (Code.auth && Code.auth.token) return Code.auth.token() || ''; } catch (e) { }
    return '';
  }

  /* 统一的请求头：x-session（自建会话）与 authorization（回退）都带上。
     服务端两条路都会试，这里不该替它决定用哪条。 */
  function authHeaders(extra) {
    var h = {
      'content-type': 'application/json',
      'apikey': apiKey()
    };
    var t = userToken();
    if (t) { h['x-session'] = t; h['authorization'] = 'Bearer ' + t; }
    else { h['authorization'] = 'Bearer ' + apiKey(); }
    if (extra) for (var k in extra) h[k] = extra[k];
    return h;
  }
  var KEY = 'code:oj:';

  function esc(s) { return U.esc ? U.esc(s) : String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  /* ============================================================
     凭据存哪：三档开关
     ------------------------------------------------------------
     · server —— 存服务端，换设备能用
     · local  —— 存本机（加密，密钥不可导出）
     · none   —— 不存，每次手填

     ---------- 为什么必须让用户选，而不是我们替他定 ----------
     三档的安全性质**不一样**，而且差别是实质性的：

       none   最安全，代价是每次手填
       local  加密、密钥不可导出 → **我们拿不到明文**
       server 跨设备方便，但**服务端能解密**（密钥在它的环境里）

     所以默认给 **local**。
     默认给 server 等于替用户选了"方便但服务端能解密" ——
     而这个差别如果不说明，用户根本不知道自己放弃了什么。

     ---------- server 档到底承诺了什么 ----------
     只承诺「**拖库拿不到明文**」：库里只有密文，密钥在 Edge Function
     的环境变量里，不在库里。
     不能承诺「我们拿不到」—— 服务端本身当然能解密。
     想拿这个承诺就选 local。这一点在界面上直说，不包装。
     ============================================================ */
  var STORE = {
    NONE: 'none',
    LOCAL: 'local',
    SERVER: 'server'
  };
  var STORE_DESC = {
    none: '不存 —— 每次手填，什么都不留（最安全）',
    local: '存本机 —— 加密，密钥不可导出，我们拿不到明文',
    server: '存服务端 —— 换设备能用；拖库拿不到明文，但服务端能解密'
  };

  var state = { agreed: false, oj: 'codeforces', pid: '', lang: '54', cred: '',
    store: STORE.LOCAL };

  /* ============================================================
     凭据的本地加密存储
     ------------------------------------------------------------
     为什么加密：明文 cookie 躺在 localStorage 里，
     任何人打开 DevTools 扫一眼就能拿走 —— 而它等价于你在 OJ 的登录态。

     ---------- 密钥怎么来：随机生成 + 不可导出 ----------
     用 AES-GCM 256 位密钥，generateKey 的第二个参数传 false =
     **不可导出**（non-extractable）。含义是：连我们自己的代码
     都调不出密钥本体（crypto.subtle.exportKey 会直接抛错）。

     所以密钥存在 IndexedDB 里也只是个"黑盒句柄"：
     能用来加解密，但没人能把它读出来抄走。
     这比"再硬编码一个密钥去加密"强 —— 硬编码的密钥写在源码里，
     随页面一起下发，等于没加密。这一点是决定性的。

     ---------- 必须说清的局限（不能吹） ----------
     本地加密**挡不住**在你的页面里执行的 XSS：
     恶意脚本可以直接调 decrypt 拿到明文，跟它直接读 localStorage 一样。
     它真正挡住的是：
       · 别人打开 DevTools / 导走 localStorage 文件看明文
       · 别的扩展或脚本批量扫 localStorage 收集 cookie
       · 备份、同步、导出时明文外泄
     这是 Web 端本地加密的固有上限，如实写在这里。

     ---------- 代价：密钥丢了凭据就作废 ----------
     清浏览器数据会把 IndexedDB 一起清掉，那时旧密文解不开，
     必须重新填一次凭据。这个代价换来上面的收益，我认为值得，
     所以解不开时**明确提示重新填**，不静默当成"没填过"。
     ============================================================ */
  var WC = (root.crypto && root.crypto.subtle) ? root.crypto : null;
  var DBP = null;

  function idb() {
    if (DBP) return DBP;
    DBP = new Promise(function (res, rej) {
      var q = indexedDB.open('code-oj-cred', 1);
      q.onupgradeneeded = function () { q.result.createObjectStore('k'); };
      q.onsuccess = function () { res(q.result); };
      q.onerror = function () { rej(q.error || new Error('IndexedDB 打不开')); };
    });
    return DBP;
  }

  /* 取（或首次生成）密钥。non-extractable，见上。 */
  function getKey() {
    if (!WC) return Promise.reject(new Error('NO_WEBCRYPTO'));
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction('k', 'readwrite'), st = tx.objectStore('k'), g = st.get('k1');
        g.onsuccess = function () {
          if (g.result) return res(g.result);
          WC.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
            .then(function (k) { try { st.put(k, 'k1'); } catch (e) { } res(k); }, rej);
        };
        g.onerror = function () { rej(g.error || new Error('读密钥失败')); };
      });
    });
  }

  function b64e(u8) {
    var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s);
  }
  function b64d(str) {
    var b = atob(str), u = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  }

  /* 密文格式：enc1:<iv>:<ct>
     ⚠ IV 必须每次随机 —— AES-GCM 复用 IV 会直接泄露明文，
       这是 GCM 最致命的误用，所以绝不缓存 IV。 */
  function encryptStr(plain) {
    return getKey().then(function (k) {
      var iv = new Uint8Array(12);
      (root.crypto || {}).getRandomValues ? root.crypto.getRandomValues(iv)
        : (function () { for (var i = 0; i < 12; i++) iv[i] = Math.floor(Math.random() * 256); })();
      return WC.subtle.encrypt({ name: 'AES-GCM', iv: iv }, k,
        new TextEncoder().encode(plain)).then(function (ct) {
          return 'enc1:' + b64e(iv) + ':' + b64e(new Uint8Array(ct));
        });
    });
  }

  function decryptStr(env) {
    if (!env) return Promise.resolve('');
    /* 红队 V-04：旧版对非 enc1: 的值**原样返回**。
       那是为兼容早期明文设计的，但意味着任何非密文值都被当明文读出 ——
       包括误写进来的其它数据。明文迁移早已自动完成（见 migrate），
       所以兼容分支可以去掉：不是密文就当作读不出来，
       让界面提示重新填，而不是把一个奇怪的值塞进输入框。 */
    if (env.indexOf('enc1:') !== 0) {
      return Promise.reject(new Error('CRED_UNREADABLE'));
    }
    return getKey().then(function (k) {
      var parts = env.split(':');
      if (parts.length !== 3) return Promise.reject(new Error('密文格式不对'));
      return WC.subtle.decrypt({ name: 'AES-GCM', iv: b64d(parts[1]) }, k, b64d(parts[2]))
        .then(function (pt) { return new TextDecoder().decode(pt); });
    });
  }

  /* 旧的明文凭据：读到就自动升级成密文，不能让老用户莫名其妙失效 */
  function migrate(oj, raw) {
    if (!raw || raw.indexOf('enc1:') === 0) return Promise.resolve();
    return saveCred(oj, raw).then(function () { }, function () { });
  }

  /* ============================================================
     server 档：向服务端收**密文**
     ------------------------------------------------------------
     注意这里前端**只做收发**，不做加解密：
     密钥在 Edge Function 的环境变量里，浏览器拿不到它 ——
     浏览器拿到了就等于密钥随页面下发，那加密就没意义了。
     所以浏览器收到的是密文，要提交时原样回传给转发函数，
     由转发函数解密后拿去提交。
     ============================================================ */
  function serverGet(oj) {
    var url = fnUrl('oj-cred');
    return fetch(url, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action: 'get', oj: oj })
    }).then(function (r) {
      return r.json().then(function (j) {
        if (!j.ok) throw new Error(j.error || 'HTTP ' + r.status);
        return j.cred || '';
      }, function () { throw new Error('返回不是合法 JSON'); });
    });
  }
  /* 发明文给服务端、由服务端加密后落盘。
     这一档的性质就是这样（服务端能解密），界面上已写明。 */
  function serverSet(oj, plain) {
    var url = fnUrl('oj-cred');
    return fetch(url, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action: 'save', oj: oj, cred: plain || '' })
    }).then(function (r) {
      return r.json().then(function (j) {
        if (!j.ok) throw new Error(j.error || 'HTTP ' + r.status);
        return true;
      }, function () { throw new Error('返回不是合法 JSON'); });
    });
  }

  function loadCred(oj) {
    /* 同步返回"这一刻能拿到的明文"，加密版本随后填回输入框。
       不能让调用方等 Promise —— 界面初始化是同步的。 */
    try { return localStorage.getItem(KEY + 'cred:' + oj) || ''; } catch (e) { return ''; }
  }
  function loadCredText(oj) {
    var raw = loadCred(oj);
    if (!raw) return Promise.resolve('');
    return decryptStr(raw).catch(function () {
      /* 解不开：多半是密钥被清了。**抛出而不是返回空** ——
         返回空的话用户会以为自己从没填过，于是反复填，
         而每次填完又立刻被覆盖成读不出的状态。 */
      var e = new Error('CRED_UNREADABLE'); e.raw = raw; throw e;
    });
  }
  function saveCred(oj, v) {
    if (!WC) {
      /* 没有 WebCrypto 就**绝不落盘明文**。
         静默写明文 = 用户以为加密了其实没有，这比不加密更糟。 */
      return Promise.reject(new Error('NO_WEBCRYPTO'));
    }
    if (!v) {
      try { localStorage.removeItem(KEY + 'cred:' + oj); } catch (e) { }
      return Promise.resolve();
    }
    return encryptStr(v).then(function (env) {
      try { localStorage.setItem(KEY + 'cred:' + oj, env); } catch (e) { }
    });
  }
  function loadAgree() {
    try { return localStorage.getItem(KEY + 'agreed') === '1'; } catch (e) { return false; }
  }
  function saveAgree(v) {
    try { localStorage.setItem(KEY + 'agreed', v ? '1' : '0'); } catch (e) { }
  }

  /* ---------- 提交 ---------- */
  function submit(cb) {
    var path = (Code.app && Code.app.currentPath) ? Code.app.currentPath() : '';
    if (U && U.$) {
      var p = U.$('#oj-pid'), l = U.$('#oj-lang'), o = U.$('#oj-site');
      var c = U.$('#oj-cred'), a = U.$('#oj-agree');
      if (p) state.pid = p.value.trim();
      if (l) state.lang = l.value;
      if (o) state.oj = o.value;
      if (c) state.cred = c.value.trim();
      if (a) { state.agreed = a.checked; saveAgree(a.checked); }
    }

    function say(cls, text) {
      var o = U && U.$ ? U.$('#oj-result') : null;
      if (o) o.innerHTML = '<div class="jr-line ' + cls + '">' + esc(text) + '</div>';
      if (cb) cb(cls, text);
    }

    /* 三项必填，缺哪个说哪个 —— 笼统说"提交失败"会让人反复重试 */
    if (!state.agreed) return say('warn', '请先勾选「我已知悉风险」。');
    if (!state.pid) return say('warn', '还没填题号（比如 4A）。');
    if (!state.cred) return say('warn', '还没填账号凭据（cookie），填法见下方说明。');

    var code = (Code.editor && Code.editor.value) ? Code.editor.value() : '';
    if (!String(code).trim()) return say('warn', '编辑器是空的。');

    /* 语言要跟文件匹配：拿着 .py 的源码按 G++ 提交必然编译错误，
       而这个错看起来像"平台判错"，用户会去查平台。 */
    var ext = String(path).split('.').pop().toLowerCase();
    if (ext === 'py' && /G\+\+|C\d/.test(langName())) {
      return say('warn', '文件是 Python，但选的提交语言是 ' + langName() + '，会编译失败。请改选 Python。');
    }
    if ((ext === 'cpp' || ext === 'c') && /Python/.test(langName())) {
      return say('warn', '文件是 C/C++，但选的提交语言是 Python，会判错。请改选 G++。');
    }

    say('', '提交中…');
    /* 按档位保存。**保存失败一律不阻断提交** ——
       存不下只是下次要重填，而阻断提交会让用户以为功能坏了。 */
    var saveP;
    if (state.store === STORE.NONE) {
      /* 不存：把之前留的都清掉。
         否则用户以为选了"不存"，旧凭据还躺在本地 —— 这比不给他选更糟。 */
      saveP = saveCred(state.oj, '').catch(function () { });
      try { localStorage.removeItem(KEY + 'cred:' + state.oj); } catch (e) { }
    } else if (state.store === STORE.SERVER) {
      /* 这一档也顺手清掉本地的，避免两处各留一份 ——
         用户改了档位却两处都有，他自己也不知道哪个在生效。 */
      saveP = serverSet(state.oj, state.cred);
      try { localStorage.removeItem(KEY + 'cred:' + state.oj); } catch (e) { }
    } else {
      saveP = saveCred(state.oj, state.cred);
    }
    saveP.then(post, function (e) {
      if (e && e.message === 'NO_WEBCRYPTO') {
        var w = U && U.$ ? U.$('#oj-result') : null;
        if (w) w.innerHTML += '<div class="jr-line warn">' +
          '这台设备不支持本地加密，凭据**没有保存**（下次要重填）。' +
          '提交照常进行。</div>';
      }
      return post();
    });
    return;

    function post() {
    /* index.html 里 oj.js 先于 cloud.js 加载，所以地址必须到用时才算，
       不能在模块加载时存进常量 —— 那时 Code.cloud 还没挂上来。 */
    var proxy = fnUrl('oj-proxy');
    if (!proxy) {
      say('bad', '还没配上后端地址，代提交用不了；你的代码**没有**被提交。'); return;
    }
    fetch(proxy, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ oj: state.oj, pid: state.pid, code: code, lang: state.lang, cred: state.cred })
    }).then(function (r) {
      /* 服务没部署时返回的是 404 的 HTML 页面，直接 r.json() 会抛
         "Unexpected token <" —— 用户看不出是没部署还是判题挂了。 */
      if (!r.ok) throw new Error('提交服务不可达（HTTP ' + r.status + '，可能还没部署 oj-proxy）');
      return r.json();
    }).then(function (j) {
      if (!j.ok) return say('bad', j.error || '提交失败');
      var v = j.verdict || 'UNKNOWN';
      var cls = v === 'AC' ? 'ok' : (v === 'UNKNOWN' ? 'warn' : 'bad');
      var txt = verdictText(v);
      if (j.timeMs) txt += ' · ' + j.timeMs + ' ms';
      if (j.memKb) txt += ' · ' + Math.round(j.memKb / 1024) + ' MB';
      if (j.remoteId) txt += ' · 提交号 ' + j.remoteId;
      say(cls, txt);
    }).catch(function (e) {
      /* 网络失败要说清"没提交出去"，否则用户会以为判题结果是真的 */
      say('bad', '连不上提交服务：' + (e.message || e) + '。你的代码**没有**被提交。');
    });
    }
  }

  /* 把解密后的凭据填回输入框。
     三条分支必须分开报，不能都当成"没填过"：
       · 空        → 正常的"还没填"
       · 旧明文    → 悄悄升级成密文，用户无感
       · 解不开    → 密钥丢了，必须明确说"请重新填"，
                     否则用户会以为自己从没填过而反复填 */
  function fillCred(input, oj) {
    if (!input) return;
    if (state.store === STORE.NONE) { input.value = ''; return; }
    if (state.store === STORE.SERVER) {
      input.value = '';
      input.placeholder = '正在从服务端取…';
      serverGet(oj).then(function (t) {
        input.value = t || '';
        input.placeholder = '登录 OJ 后复制的 cookie';
      }, function (e) {
        /* 取失败要说明原因，不能默默空着 ——
           空着的话用户会以为自己从没存过，于是又填一遍。 */
        input.placeholder = '取不到服务端凭据：' + String(e.message || e).slice(0, 60);
      });
      return;
    }
    var raw = loadCred(oj);
    if (!raw) { input.value = ''; return; }
    if (raw.indexOf('enc1:') !== 0) {
      input.value = raw;                     /* 旧明文：先照常显示 */
      migrate(oj, raw);                      /* 再悄悄升级 */
      return;
    }
    input.value = '';
    input.placeholder = '正在解密…';
    loadCredText(oj).then(function (t) {
      input.value = t;
      input.placeholder = '登录 OJ 后复制的 cookie';
    }, function (e) {
      input.placeholder = '之前的凭据读不出来了（密钥丢了），请重新填';
    });
  }

  /* 每档的实际含义必须写出来。
     只写"本地/服务端/不存"的话，用户看不出 server 档服务端能解密，
     会以为三档一样安全 —— 那这个开关就是骗人的。 */
  function showStoreNote() {
    var n = U && U.$ ? U.$('#oj-store-note') : null;
    if (!n) return;
    var txt = {
      none: '什么都不存。每次提交都要重新填一次凭据。',
      local: '加密后存在这台设备，密钥不可导出 —— <b>我们拿不到明文</b>。' +
             '清浏览器数据会连密钥一起清掉，那时需要重填。',
      /* ⚠ 文案里不要出现"我们拿不到"这个字面 ——
         它在引导句里出现过一次（"要…请选存本机"），
         结果断言用全文匹配时把引导当成了声称，误报红。
         消除歧义后，断言可以严格地写成"server 档绝不能出现这几个字"。 */
      server: '存在服务端，换设备能用。<b>拖库拿不到明文</b>（库里只有密文），' +
              '<b>但服务端能解密</b>。想要更强的保证请选「存本机」。'
    }[state.store] || '';
    n.innerHTML = txt;
  }

  function langName() {
    var s = (SUPPORTED.filter(function (x) { return x.id === state.oj; })[0] || {}).langs || [];
    var m = s.filter(function (x) { return x.id === state.lang; })[0];
    return m ? m.name : state.lang;
  }
  function verdictText(v) {
    return ({ AC: '通过', WA: '答案错误', TLE: '超时', MLE: '内存超限',
      RE: '运行错误', CE: '编译错误', UNKNOWN: '结果未知' })[v] || v;
  }

  function init() {
    var box = (U && U.$) ? U.$('#oj-box') : null;
    if (!box) return;
    var agreed = loadAgree();
    state.agreed = agreed;
    try {
      var sv = localStorage.getItem(KEY + 'store');
      if (sv && STORE_DESC[sv]) state.store = sv;
    } catch (e) { }

    box.innerHTML =
      '<div class="oj-note">' +
        '<b>这个功能是代提交，用你自己的账号发到目标平台。</b>' +
        '平台可能认为自动化提交违反其服务条款，' +
        '<b>限流或封号的风险由你自己承担</b>。' +
        '凭据<b>加密后</b>存在你这台设备（密钥不可导出），转发服务不保存。' +
      '</div>' +
      '<div class="oj-row"><label>平台</label><select id="oj-site">' +
        SUPPORTED.map(function (s) {
          return '<option value="' + s.id + '">' + esc(s.name) + '</option>';
        }).join('') +
      '</select>' +
      '<label>题号</label><input id="oj-pid" placeholder="如 4A" spellcheck="false">' +
      '<label>语言</label><select id="oj-lang">' +
        SUPPORTED[0].langs.map(function (l) {
          return '<option value="' + l.id + '">' + esc(l.name) + '</option>';
        }).join('') +
      '</select></div>' +
      '<div class="oj-row"><label>存哪</label><select id="oj-store">' +
        ['none', 'local', 'server'].map(function (k) {
          return '<option value="' + k + '"' + (k === state.store ? ' selected' : '') + '>' +
            esc(STORE_DESC[k]) + '</option>';
        }).join('') +
      '</select></div>' +
      '<div class="oj-row"><label>凭据</label>' +
        '<input id="oj-cred" placeholder="登录 OJ 后复制的 cookie" spellcheck="false">' +
      '</div>' +
      '<div class="oj-help" id="oj-store-note"></div>' +
      '<div class="oj-help">取法：登录目标平台 → 按 F12 → Console 里执行 ' +
        '<code>document.cookie</code> → 把输出粘贴到上面。</div>' +
      '<div class="oj-row"><label class="oj-check">' +
        '<input type="checkbox" id="oj-agree"' + (agreed ? ' checked' : '') + '>' +
        '我已知悉风险，自愿使用' +
      '</label>' +
      '<button class="btn tiny primary" id="oj-submit">提交</button></div>' +
      '<div id="oj-result" class="judge-result"></div>';

    var site = U.$('#oj-site');
    site.addEventListener('change', function () {
      state.oj = site.value;
      fillCred(U.$('#oj-cred'), state.oj);
    });

    var sel = U.$('#oj-store');
    sel.addEventListener('change', function () {
      state.store = sel.value;
      try { localStorage.setItem(KEY + 'store', state.store); } catch (e) { }
      showStoreNote();
      /* 切档就要按新档重新取 ——
         不重新取的话，从 local 切到 server 后输入框还是旧的本地凭据，
         而保存时会存到服务端：**用户以为存这，实际存那**。 */
      fillCred(U.$('#oj-cred'), state.oj);
    });
    U.$('#oj-submit').addEventListener('click', function () { submit(); });
    showStoreNote();
    fillCred(U.$('#oj-cred'), state.oj);
  }

  Code.oj = { init: init, submit: submit, SUPPORTED: SUPPORTED,
    verdictText: verdictText, state: state,
    encryptStr: encryptStr, decryptStr: decryptStr, loadCredText: loadCredText };
})(typeof window !== 'undefined' ? window : globalThis);
