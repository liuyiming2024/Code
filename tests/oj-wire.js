/* 代提交：前端到后端的接线回归
 * 这一层曾经整根没接上：UI/加密/Edge Function/SQL 都齐，
 * 但地址常量从没赋值，请求落到 github.io 根下 404。 */
const fs=require('fs'),path=require('path');
const R=path.join(__dirname, '..');
let pass=0,fail=0;
const ok=(n,c)=>{c?(pass++,console.log('  ✅ '+n)):(fail++,console.log('  ❌ '+n))};
const oj=fs.readFileSync(path.join(R,'js/oj.js'),'utf8');
const cl=fs.readFileSync(path.join(R,'js/cloud.js'),'utf8');
const idx=fs.readFileSync(path.join(R,'index.html'),'utf8');
console.log('代提交前后端接线');
ok('cloud.js 暴露 endpoint 与 apiKey', /endpoint:\s*function/.test(cl) && /apiKey:\s*function/.test(cl));
ok('oj.js 不再用没赋值的裸 Code.SUPABASE_URL 拼地址', !/\(Code\.SUPABASE_URL\s*\|\|\s*''\)\s*\+/.test(oj));
ok('oj.js 经 fnUrl 统一构造函数地址', /function fnUrl/.test(oj) && /fnUrl\('oj-proxy'\)/.test(oj) && /fnUrl\('oj-cred'\)/.test(oj));
ok('apikey 走 cloud.apiKey()', /'apikey':\s*apiKey\(\)/.test(oj));
ok('地址到用时才算（oj.js 先于 cloud.js 加载）', /var proxy = fnUrl\('oj-proxy'\)/.test(oj));
ok('函数不可达时给人话而非 JSON 解析错', /可能还没部署 oj-proxy/.test(oj));
ok('服务没部署时明确说代码没被提交', /代码\*\*没有\*\*被提交/.test(oj));
ok('默认项目与主站统一身份一致', /pimryrsxkwyafmponegp\.supabase\.co/.test(cl));
ok('index.html 不再自称纯前端无后端', !/纯前端无后端/.test(idx));
ok('判题注释写明远程代提交需主动开启', /远程代提交.*面板/.test(idx));
console.log('\n通过 '+pass+'，失败 '+fail);
process.exit(fail?1:0);
