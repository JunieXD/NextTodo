const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/markdown-QP_fa-_u.js","assets/rolldown-runtime-COiEfhsA.js","assets/libs-tmjHRr1H.js","assets/Markdown-Bpt3gvTx.js","assets/app-DYj9uM_t.js","assets/app-8woLCyJp.css","assets/schemes-Cd0k42KV.js","assets/md-looks-KgSiSKGD.js","assets/md-formats-DJErnsZ-.js","assets/md-formats-D7rJjL8g.js"])))=>i.map(i=>d[i]);
import{i as e}from"./rolldown-runtime-COiEfhsA.js";import{Sr as t,Ti as n,Ur as r,_r as i,gi as a,hi as o,li as s,ri as c,ur as l}from"./libs-tmjHRr1H.js";import{Ac as u,An as d,As as f,Ba as p,Bn as m,Cd as h,Cl as g,Dc as _,Dd as v,Dl as y,Ec as ee,Ed as b,El as x,Fl as te,Fo as ne,Fs as re,G as ie,Gd as ae,Ii as oe,Io as S,Ji as se,Jo as C,Js as ce,Kc as w,Kn as le,Ko as ue,Kr as de,Ld as fe,Li as pe,Lo as me,Ls as he,Ml as ge,Nc as _e,Ni as ve,Nr as ye,Ns as be,Oc as xe,Ol as T,On as Se,Os as Ce,Pa as we,Pn as Te,Po as Ee,Qa as De,Qo as Oe,Ro as ke,Sc as Ae,Sd as je,Sl as Me,Su as Ne,Tc as Pe,Ti as Fe,Tl as Ie,U as Le,Ua as Re,Un as ze,Ut as Be,Vn as Ve,Vs as He,W as Ue,Wa as We,Wd as E,Wn as Ge,Xc as D,Yd as Ke,Ys as qe,Za as Je,Zc as Ye,_c as Xe,_s as Ze,ac as Qe,ai as $e,ao as et,at as tt,bd as O,br as nt,bs as rt,da as it,dc as k,di as at,ds as ot,ec as st,ed as ct,fi as lt,fl as ut,fo as A,fr as dt,fs as ft,g as pt,gl as mt,h as j,hu as ht,ia as gt,ic as _t,id as M,ii as vt,iu as yt,jc as bt,jd as xt,jr as St,kc as Ct,ki as wt,kn as N,lc as Tt,ll as Et,lt as Dt,lu as P,m as Ot,ma as kt,mi as At,mt as jt,mu as F,nc as Mt,nd as I,ni as Nt,no as L,ns as Pt,nt as Ft,oc as R,od as It,oi as Lt,pa as z,pi as Rt,pl as zt,qd as B,qr as Bt,r as Vt,rc as Ht,rd as Ut,ri as Wt,rl as Gt,ro as Kt,ru as qt,sc as Jt,si as Yt,tc as Xt,td as Zt,ti as Qt,uc as V,ul as $t,vc as en,vd as tn,vi as nn,wa as rn,wc as H,wi as an,xl as on,yc as sn,yd as cn,yi as ln,zd as U,zo as un,zs as dn}from"./app-DYj9uM_t.js";import{n as fn}from"./pin-card-BqTlXgGp.js";import{n as pn,r as mn}from"./schemes-Cd0k42KV.js";var W=e(a(),1),G=class{code;message;constructor(e,t){this.code=e,this.message=t}},hn={undo:B(`插件无撤销改动的权限`),backup:B(`插件无读取备份的权限`),clipboard:B(`插件无读取剪贴板的权限`),location:B(`插件无获取位置的权限`),microphone:B(`插件无使用麦克风的权限`),calendar:B(`插件无读取系统日历的权限`),network:B(`插件无连接网站的权限`),attach:B(`插件无添加和删除附件的权限`),settings:B(`插件无修改设置的权限`),share:B(`插件无管理共享的权限`),ai:B(`插件无使用 AI 整理的权限`)},K=e=>new G(`forbidden`,hn[e]);function q(e,t){if(typeof e!=`string`||!e.trim()||e.length>2*t||[...e].length>t)throw new G(`invalid`,B(`文字不能为空，最多 {{count}} 字`,{count:t}));return e}function gn(e,t){try{return new URL(e,t)}catch{return null}}function J(e,t){let n=t(typeof e==`string`?e:String(e));if(!n.ok)throw new G(`invalid`,n.error);return n.value}function _n(e,t=new Set){if(e===null||typeof e==`boolean`||typeof e==`string`)return!0;if(typeof e==`number`)return Number.isFinite(e);if(typeof e!=`object`||t.has(e))return!1;let n=Object.keys(e);if(Array.isArray(e)?n.length!==e.length||n.some((e,t)=>e!==String(t)):Object.getPrototypeOf(e)!==Object.prototype)return!1;t.add(e);let r=Object.values(e).every(e=>_n(e,t));return t.delete(e),r}async function Y(e,t){try{return await t}catch(t){throw t instanceof O?new G(t.status===400?`invalid`:t.status===404?`not_found`:`failed`,L(e,t)):t}}async function X(e,t){try{return await t}catch(t){throw new G(`failed`,L(e,t))}}var vn=`nexttodo.pluginWrites`,yn=60,Z=e=>fe(vn,async()=>{let t=Date.now(),n=JSON.parse(localStorage.getItem(vn)??`{}`),r=Object.fromEntries(Object.entries(n).map(([e,n])=>[e,n.filter(e=>t-e<6e4)]));if((r[e]??[]).length>=yn)throw new G(`too_fast`,B(`插件写入过于频繁，每分钟最多 {{count}} 次`,{count:yn}));r[e]=[...r[e]??[],t],localStorage.setItem(vn,JSON.stringify(Object.fromEntries(Object.entries(r).filter(([,e])=>e.length))))}),bn=new Map,xn=new Set,Sn=(e,t)=>e.some(e=>e===`*`||e===t||e.startsWith(`*.`)&&t.endsWith(e.slice(1))),Cn={"auth.signIn":async({plugin:e,m:t,at:n,user:r,signal:i,confirm:a,live:o},s)=>{if(n.place===`background`)throw new G(`unsupported`,B(`后台无法登录其他网站`));if(ce)throw new G(`unsupported`,B(`仅可在主窗口中登录其他网站`));let c=gn(q(s[0],8e3));if(c?.protocol!==`https:`)throw new G(`invalid`,B(`登录页须为 https 网址`));if(!Sn(t.network??[],c.hostname))throw new G(`invalid`,B(`登录页的网站须在 network 中`));if(c.searchParams.get(`redirect_uri`)!==`https://juniexd.github.io/NextTodo/oauth/`)throw new G(`invalid`,B(`redirect_uri 须为 nt.auth.redirect`));let l=`${r.id} ${e.id}`;bn.get(l)?.abort();let u=new AbortController;bn.set(l,u);let d=()=>u.abort();i.addEventListener(`abort`,d);try{return!await a({title:B(`登录其他网站？`),body:B(`“{{name}}”请求登录 {{site}} 上的账号`,{name:z(t.name),site:c.hostname}),ok:B(`继续`)})||u.signal.aborted||!o()?null:await Mt(c,u.signal)}finally{i.removeEventListener(`abort`,d),bn.get(l)===u&&bn.delete(l)}},backup:async({plugin:e,user:t,may:n})=>{if(!n(`backup`))throw K(`backup`);if(e.scope)throw new G(`forbidden`,B(`限定了范围的插件无法读取备份`));if(t.local)throw new G(`unsupported`,B(`本机模式中无法读取备份`));let r=`${t.id} ${e.id}`;if(xn.has(r))throw new G(`too_fast`,B(`插件上一次读取的备份尚未完成`));xn.add(r);try{return await Y(B(`读取备份`),b(F(new Date)))}finally{xn.delete(r)}}},wn=[`off`,`low`,`high`],Tn=20971520,En=33e4,Dn=new Set;async function On(e){let{system:t=``,messages:n,images:r=[],json:i=!1,thinking:a=null}=typeof e==`object`&&e?e:{};if(typeof t!=`string`||!Array.isArray(n)||!n.every(e=>{let t=e;return typeof t?.content==`string`&&(t.role===`user`||t.role===`assistant`)})||typeof i!=`boolean`||a!==null&&!wn.includes(a))throw new G(`invalid`,B(`请求应为 {system?, messages, images?, json?, thinking?}：messages 为 [{role, content}]，role 为 user 或 assistant，thinking 为 off、low、high 之一`));if(!Array.isArray(r)||!(e=>e.every(e=>e instanceof Blob&&Xe.has(e.type)&&e.size<=5242880))(r)||r.length>10||r.reduce((e,t)=>e+t.size,0)>Tn)throw new G(`invalid`,B(`images 应为 PNG、JPEG、WebP 或 GIF 图片，单张不超过 5 MB，最多 10 张，合起来不超过 20 MB`));return{system:t,messages:n.map(({role:e,content:t})=>({role:e,content:t})),images:await Promise.all(r.map(async e=>({type:e.type,data:await oe(e).catch(()=>{throw new G(`failed`,B(`无法读取图片`))})}))),json:i,thinking:a}}function kn({may:e,store:t}){if(!e(`ai`))throw K(`ai`);if(!V(t.getView().board,`ai`))throw new G(`forbidden`,B(`这台设备未启用 AI 整理`))}var An={"ai.complete":async(e,t)=>{let{plugin:n,user:r,live:i}=e;kn(e);let a=`${r.id} ${n.id}`;if(Dn.has(a))throw new G(`too_fast`,B(`插件上一次调用 AI 还没有回答`));Dn.add(a);try{let e={plugin:n.id,...await On(t[0]),config:ge(r.id)};return i()?await je(`POST`,`/ai/complete`,e,En,{user:r.id}).catch(e=>{throw e instanceof O?new G({400:`invalid`,403:`forbidden`,409:`unsupported`,429:`too_fast`}[e.status]??`failed`,L(B(`AI 回答`),e)):e}):void 0}finally{Dn.delete(a)}},"ai.available":async e=>{let{user:t}=e;kn(e);let n=ge(t.id)??te(await Y(B(`读取 AI 设置`),je(`GET`,`/ai/settings`,void 0,void 0,{user:t.id})));return n?{model:n.model,images:n.vision}:null}},jn=[`primary`,`error`,`warn`,`neutral`],Mn=[`title`,`end`,`below`];function Nn(e){if(e===null)return null;let t=e,n=jn.find(e=>e===t?.color),r=Mn.find(e=>e===t?.place),{html:i,rank:a,times:o}=t??{};if(typeof t?.text!=`string`||!n||t.place!==void 0&&!r||i!==void 0&&typeof i!=`string`||a!==void 0&&!(e=>typeof e==`number`&&Number.isInteger(e)&&e>=-(2**31)&&e<2**31)(a)||o!==void 0&&!(e=>typeof e==`object`&&!!e&&!Array.isArray(e)&&Object.values(e).every(e=>typeof e==`string`))(o))throw new G(`invalid`,B(`小标签应为 {text, color, place?, html?, rank?, times?} 或 null，color 为 primary、error、warn、neutral 之一，place 为 title、end 或 below，html 为文字，rank 为整数，times 为 {日期: 文字}`));for(let e of Object.keys(o??{}))J(e,D);return{text:t.text,color:n,...r&&{place:r},...typeof i==`string`&&{html:i},...a!==void 0&&{rank:a},...o&&{times:o}}}function Pn(e){if(e===null)return null;let t=e,n=jn.find(e=>e===t?.color);if(typeof t?.text!=`string`||!n)throw new G(`invalid`,B(`标记应为 {text, color} 或 null，color 为 primary、error、warn、neutral 之一`));return{text:t.text,color:n}}function Fn(e,t){if(t===null)return null;let{later:n,tasks:r,rows:i}=t??{};if(n!==void 0&&!(e=>Array.isArray(e)&&e.every(e=>Number.isSafeInteger(e?.at)))(n))throw new G(`invalid`,B(`卡片的 later 应为一组 {at, …}，at 为 Unix 毫秒，其余同卡片`));if(r!==void 0&&!(Array.isArray(r)&&r.every(e=>typeof e==`string`&&Nt.test(e))))throw new G(`invalid`,B(`卡片的 tasks 应为一组事项 ID`));return{...Ln(e,t),...n&&{later:n.map(t=>({at:t.at,...Ln(e,t)}))},...r!==void 0&&{tasks:r},...i!==void 0&&{rows:In(e,i)}}}function In({m:e},t){let n=()=>new G(`invalid`,B(`卡片的 rows 应为一组 {id, title, text?, value?, done?, open?}，done 为 true 或 false，其余为文字`));if(!Array.isArray(t))throw n();return t.map(t=>{let{id:r,title:i,text:a,value:o,done:s,open:c}=t??{},l=e=>e===void 0||typeof e==`string`;if(typeof r!=`string`||typeof i!=`string`||!l(a)||!l(o)||!l(c)||s!==void 0&&typeof s!=`boolean`)throw n();if(c!==void 0&&!e.pages?.some(e=>e.id===c))throw new G(`not_found`,B(`plugin.json 中没有卡片要打开的页面“{{page}}”`,{page:c}));return{id:r,title:i,...a!==void 0&&{text:a},...o!==void 0&&{value:o},...s!==void 0&&{done:s},...c!==void 0&&{open:c}}})}function Ln({m:e,may:t},n){let{title:r,text:i,value:a,progress:o,html:s}=n??{};if(typeof r!=`string`||typeof i!=`string`||a!==void 0&&typeof a!=`string`||o!==void 0&&typeof o!=`number`||s!==void 0&&typeof s!=`string`)throw new G(`invalid`,B(`卡片应为 {title, text, value?, progress?, html?} 或 null，progress 为 0 到 1 的数，其余为文字`));for(let{dataset:n}of new DOMParser().parseFromString(s??``,`text/html`).querySelectorAll(`[data-open], [data-shortcut], [data-task], [data-done]`)){let{open:r,shortcut:i,task:a,done:o,due:s}=n;if(r!==void 0&&!e.pages?.some(e=>e.id===r))throw new G(`not_found`,B(`plugin.json 中没有卡片要打开的页面“{{page}}”`,{page:r}));if(i!==void 0&&!e.shortcuts?.some(e=>e.id===i))throw new G(`not_found`,B(`plugin.json 中没有卡片要打开的快捷入口“{{shortcut}}”`,{shortcut:i}));if([a,o].some(e=>e!==void 0&&!Nt.test(e)))throw new G(`invalid`,B(`卡片的 data-task 和 data-done 应为事项 ID`));if(o!==void 0&&!t(`write`))throw new G(`forbidden`,B(`插件无修改事项的权限`));s!==void 0&&J(s,D)}return{title:r,text:i,...a!==void 0&&{value:a},...o!==void 0&&{progress:o},...s!==void 0&&{html:s}}}function Rn({m:e},t){let n=q(t,100);if(!e.pages?.some(e=>e.id===n))throw new G(`not_found`,B(`plugin.json 中没有这个页面`));return n}var zn={"badges.list":({plugin:e,store:t})=>t.getView().board.snapshot.plugin_badges.filter(t=>t.plugin===e.id).map(({plugin:e,task:t,...n})=>({task:t,badge:n})),"badges.set":async({plugin:e,user:t,k:n,store:r,live:i,writing:a,commit:o},s)=>{let c=typeof s[0]==`string`?{[s[0]]:s[1]}:s[0];if(typeof c!=`object`||!c||Array.isArray(c))throw new G(`invalid`,B(`应为事项 ID 和小标签，或一组 {事项 ID: 小标签}`));let l=Object.entries(c).map(([t,r])=>({op:`plugin.badge`,plugin:e.id,generation:n.generation,task:t,badge:Nn(r)}));if(l.length>1e3)throw new G(`invalid`,B(`每次最多 {{max}} 个操作，本次有 {{count}} 个`,{count:l.length,max:rt}));if(!l.length||(a(),await Z(e.id),!i()))return;let u=e.scope;if(u){let n=new Set(I(r.getView().all,t.id,e.id,!0,u).tasks.map(e=>e.id));if(Object.entries(c).some(([e,t])=>t!==null&&!n.has(e)))throw new G(`forbidden`,B(`插件只能修改选定的文件夹中的事项`))}o(l)},"marks.list":({plugin:e,store:t},n)=>{let[r,i]=[J(n[0],D),J(n[1],D)];return t.getView().board.snapshot.plugin_marks.filter(t=>t.plugin===e.id&&t.day>=r&&t.day<=i).map(({day:e,text:t,color:n})=>({day:e,mark:{text:t,color:n}}))},"marks.set":async({plugin:e,k:t,live:n,writing:r,commit:i},a)=>{let o=typeof a[0]==`string`?{[a[0]]:a[1]}:a[0];if(typeof o!=`object`||!o||Array.isArray(o))throw new G(`invalid`,B(`应为日子和标记，或一组 {日子: 标记}`));let s=Object.entries(o).map(([n,r])=>({op:`plugin.mark`,plugin:e.id,generation:t.generation,day:J(n,D),mark:Pn(r)}));if(s.length>1e3)throw new G(`invalid`,B(`每次最多 {{max}} 个操作，本次有 {{count}} 个`,{count:s.length,max:rt}));s.length&&(r(),await Z(e.id),n()&&i(s))},"cards.list":({plugin:e,store:t})=>t.getView().board.snapshot.plugin_cards.filter(t=>t.plugin===e.id).map(({plugin:e,name:t,...n})=>({name:t,card:n})),"cards.set":async(e,t)=>{let{plugin:n,k:r,live:i,writing:a,commit:o}=e,s=typeof t[0]==`string`?{[t[0]]:t[1]}:t[0];if(typeof s!=`object`||!s||Array.isArray(s))throw new G(`invalid`,B(`应为名字和卡片，或一组 {名字: 卡片}`));let c=Object.entries(s).map(([t,i])=>({op:`plugin.card`,plugin:n.id,generation:r.generation,name:t,card:Fn(e,i)}));c.length&&(a(),await Z(n.id),i()&&o(c))},"cards.pin":({plugin:e,m:t,store:n,confirm:r,tapped:i},a)=>{let o=q(a[0],64);if(i(),!H.pin)throw new G(`unsupported`,B(`这台设备无法从插件中添加桌面小组件`));let s=n.getView().board.snapshot.plugin_cards.find(t=>t.plugin===e.id&&t.name===o);if(!s)throw new G(`not_found`,B(`插件没有名为“{{name}}”的卡片`,{name:o}));return X(B(`添加桌面小组件`),fn(s,it(t),r))},"sidebar.get":(e,t)=>{let n=Rn(e,t[0]);return Ue(e.store.getView().board.snapshot.plugin_data).get(`${e.plugin.id} ${n}`)??null},"sidebar.set":async(e,t)=>{let{plugin:n,k:r,live:i,writing:a,commit:o}=e,s=ie(Rn(e,t[0])),c=t[1]===null?{ok:!0,value:null}:Le(t[1],ye);if(!c.ok)throw new G(`invalid`,c.error);a(),await Z(n.id),i()&&o([{op:`plugin.set`,plugin:n.id,generation:r.generation,key:s,value:c.value}])}},Bn={data:({plugin:e,user:t,store:n,may:r})=>{let{all:i,board:a}=n.getView(),o=I(i,a.me,e.id,r(`read`),e.scope),s=new $t(i,a.now,a.me),c=()=>[...Object.keys(It).map(e=>({id:e,name:gt[e][0],on:V(a,e)})),...i.plugins.flatMap(({id:e,package:t})=>t?[{id:e,name:z(t.manifest.name),version:t.manifest.version,on:V(a,e)}]:[])],l=new Set(o.folders.map(e=>e.id));return{user:t,folders:o.folders.map(e=>e.parent_id===null||l.has(e.parent_id)?e:{...e,parent_id:null}),tasks:o.tasks.map(e=>{let t=s.status(e);return{...e,status:t===`archived`?`paused`:t}}),dependencies:o.dependencies,completions:o.completions,shares:o.shares,people:o.people,attachments:o.attachments,...r(`read`)&&{prefs:i.prefs??{},plugins:c(),...!e.scope&&{ai_jobs:o.ai_jobs}}}},apply:async({plugin:e,m:t,store:n,snack:r,undo:i,may:a,live:o,writing:s,commit:c,online:l},u)=>{s(),await Z(e.id);let d=await vt(u[0]);if(!d.ok)throw new G(d.code,d.message);if(!o())return;let f=n.getView(),p=e.scope,m=new Set(d.ops.flatMap(e=>e.op===`attachment.update`&&e.job_id!==void 0?[`attach`,`ai`]:[Qt[e.op]]));for(let e of m)if(e!==`write`&&!a(e))throw K(e);if(m.has(`ai`)){if(!V(f.board,`ai`))throw new G(`forbidden`,B(`这台设备未启用 AI 整理`));if(!a(`write`))throw new G(`forbidden`,B(`插件无修改事项的权限`));if(p)throw new G(`forbidden`,B(`只能修改部分事项的插件不能使用 AI 整理`))}if(m.has(`share`)){if(p)throw new G(`forbidden`,B(`只能修改部分事项的插件不能管理共享`));if(m.size>1)throw new G(`invalid`,B(`共享的操作要单独提交，不能和别的改动放在一起`))}if((p||!a(`write`))&&d.ops.some(e=>e.op===`completion.undo`))throw new G(`forbidden`,B(`只能修改部分事项的插件不能用 completion.undo，请用 completion.delete`));if(!a(`write`)&&!M(d.ops.filter(e=>Qt[e.op]===`write`),f.all,f.board.me,e.id))throw new G(`forbidden`,B(`插件无修改事项的权限`));if(p&&!M(d.ops,f.all,f.board.me,e.id,p))throw new G(`forbidden`,B(`插件只能修改选定的文件夹中的事项`));let h=I(f.all,f.board.me,e.id,a(`read`),p).attachments;if(d.ops.some(e=>e.op===`attachment.update`&&e.task_id!==void 0&&!h.some(t=>t.id===e.id)))throw new G(`forbidden`,B(`插件只能移动它读得到的附件`));if(Be(new $t(f.all,f.board.now,f.board.me),d.ops))throw new G(`invalid`,B(`文件夹已归档，不能添加事项`));if(!d.ops.length)return;if(m.has(`share`))return void await l(d.ops);let{id:g,effects:_}=c(d.ops,!a(`read`)||!!p),v=_.filter(e=>e.kind===`task`&&!e.after&&f.board.task(e.before.id)&&!f.board.viewed(e.before.folder_id)).length;v&&r({text:B(`{{actor}} 删除了 {{count}} 项`,{actor:B(`插件“{{name}}”`,{name:z(t.name)}),count:v}),action:B(`撤销`),onAction:()=>i(g)})},history:async({user:e,may:t,plugin:n},r)=>{if(!t(`read`)||n.scope)throw new G(`forbidden`,B(`插件无读取改动记录的权限`));let i=r[0];if(typeof i!=`object`||!i)throw new G(`invalid`,B(`选项应为 {limit, before, batch, plugin, deleted}`));let{limit:a,before:o,batch:s,plugin:c,deleted:l}=i;return(await Y(B(`读取改动记录`),je(`POST`,`/tools/log`,{limit:a,before:o,batch:s,plugin:c,deleted:l},void 0,{user:e.id}))).data},undo:async({plugin:e,user:t,may:n,live:r,writing:i,online:a},o)=>{if(i(),await Z(e.id),!n(`undo`))throw K(`undo`);if(e.scope)throw new G(`forbidden`,B(`只能修改部分事项的插件不能撤销改动`));let s=o[0];if(!Number.isSafeInteger(s))throw new G(`invalid`,B(`应为 nt.history 中的批次号`));let[c]=(await Y(B(`读取改动记录`),je(`POST`,`/tools/log`,{batch:s},void 0,{user:t.id}))).data;if(!c)throw new G(`not_found`,B(`批次 {{batch}} 不存在或已过期`,{batch:s}));if(!r())return;let l=await a([{op:`undo`,mutation:c.id}]);return l.effects.length?l.seq:null}};function Vn(e){let t=e;if(typeof t!=`object`||!t)throw new G(`invalid`,B(`截止应为 {date, time?}`));return{date:J(t.date,D),...t.time!==void 0&&{time:J(t.time,Gt)}}}async function Hn(e,t){let n=await $e(e,t);if(!n.ok)throw new G(`invalid`,n.message);return n.value}var Un={"dates.next":async(e,t)=>mt(await Hn(`Repeat`,t[0]),J(t[1],D),J(t[2],D)),"dates.times":async(e,t)=>w(await Hn(`Due`,t[0]),J(t[1],D),J(t[2],D)),"dates.day":({store:e},t)=>{let n=J(t[0],D),r=e.getView().all.prefs?.holiday_region??`CN`,[i,a,o,s,c]=[x(n),on(n),Ie(n),Me(n,r),g(n,r)];return{...i&&{lunar:{...i,text:y(i)}},...a&&{festival:a},...o&&{solarTerm:o},...s&&{holiday:s},...c&&{holidayName:c}}},"format.date":(e,t)=>qt(yt(J(t[0],D)),new Date),"format.due":(e,t)=>P(Vn(t[0]),new Date,t[1]===!0),"format.markdown":async(e,t)=>(await n(async()=>{let{markdownHtml:e}=await import(`./markdown-QP_fa-_u.js`);return{markdownHtml:e}},__vite__mapDeps([0,1,2,3,4,5,6]))).markdownHtml(J(t[0],Ye)),"format.looks":async(e,t)=>{let r=t[0];return r.length>2e4?[]:(await n(async()=>{let{looks:e}=await import(`./md-looks-KgSiSKGD.js`);return{looks:e}},__vite__mapDeps([7,8,3,1,4,2,5,6]))).looks(r)},"format.toggle":async(e,t)=>(await n(async()=>{let{toggleFormat:e}=await import(`./md-formats-D7rJjL8g.js`);return{toggleFormat:e}},__vite__mapDeps([9,8,3,1,4,2,5,6]))).toggleFormat(...t)},Wn;async function Gn(){if(Wn&&Date.now()-Wn.when<6e5)return Wn.at;let e=h===`ios`||h===`harmony`?(await U.location()).at:await Kn();if(!e)return null;let t=e=>Math.round(e*100)/100;return Wn={at:{latitude:t(e.latitude),longitude:t(e.longitude)},when:Date.now()},Wn.at}function Kn(){return new Promise((e,t)=>navigator.geolocation.getCurrentPosition(t=>e({latitude:t.coords.latitude,longitude:t.coords.longitude}),n=>n.code===n.PERMISSION_DENIED?e(null):t(Error(n.message)),{timeout:15e3}))}var qn=e=>e===void 0||typeof e==`string`&&e.length<=1e4;function Jn(e){let t=typeof e==`object`&&e?e:{},n=t.files??[];if(!qn(t.title)||!qn(t.text)||!qn(t.url)||!Array.isArray(n)||n.length>10||!n.every(e=>e instanceof File&&e.size<=20971520))throw new G(`invalid`,B(`应为 {title, text, url, files}：文字最多 10000 字，文件最多 10 个，每个最大 20 MB`));if(t.url!==void 0&&!/^https?:\/\//.test(t.url))throw new G(`invalid`,B(`网址应以 http:// 或 https:// 开头`));if(!t.text&&!t.url&&!n.length)throw new G(`invalid`,B(`要分享的应有文字、网址或文件`));return{title:t.title,text:t.text,url:t.url,files:n}}async function Yn(e){let t=++e.asked,n=await navigator.wakeLock.request(`screen`).catch(n=>{throw t===e.asked&&(e.on=!1),n});if(!e.on||t!==e.asked||e.lock&&!e.lock.released)return void n.release();e.lock=n}var Xn=new WeakMap;function Zn(e){let{seconds:t=600}=typeof e==`object`&&e?e:{};if(typeof t!=`number`||!Number.isInteger(t)||t<1||t>1500)throw new G(`invalid`,B(`录音时长应为 1 到 {{max}} 秒`,{max:Ot}));return t}function Qn(e){let{calendars:t,from:n,to:r}=typeof e==`object`&&e?e:{},i=e=>typeof e==`string`&&/^\d{4}-\d{2}-\d{2}$/.test(e)&&F(yt(e))===e;if(!Array.isArray(t)||!t.length||t.length>100||!t.every(e=>typeof e==`string`)||!i(n)||!i(r)||n>r||zt(n,r)>500)throw new G(`invalid`,B(`应为 {calendars, from, to}：日历的 ID 1 到 100 个，from 和 to 是日期，最多相隔 500 天`));return{calendars:t,from:n,to:r}}var $n=null,er=e=>e?$n??=U.systemCalendars({ask:e}).finally(()=>$n=null):U.systemCalendars({ask:e}),tr=()=>new G(`forbidden`,B(`未允许 NextTodo 读取日历，可在系统设置中允许`)),nr={"device.copy":(e,t)=>X(B(`复制`),we(q(t[0],1e5))),"device.paste":async({may:e,tapped:t})=>{if(!e(`clipboard`))throw K(`clipboard`);if(!H.paste)throw new G(`unsupported`,B(`这台设备无法读取剪贴板`));t();let n=h===`android`?U.paste().then(e=>e.text??``):navigator.clipboard.readText();return await X(B(`读取剪贴板`),n)||null},"device.share":async({signal:e,tapped:t},n)=>{if(!H.share)throw new G(`unsupported`,B(`这台设备无法分享`));t();let r=Jn(n[0]);if(h===`harmony`&&r.files.length&&(r.text||r.url))throw new G(`unsupported`,B(`鸿蒙上无法同时分享文字和文件`));if(h===`android`||h===`harmony`){let t=async e=>{let t={id:c(),name:e.name,type:e.type||`application/octet-stream`};return await pe(t,e),t};return X(B(`分享`),(async()=>{let n=await Promise.all(r.files.map(t));if(e.aborted)throw e.reason;return U.share({title:r.title,text:[r.text,r.url].filter(Boolean).join(`
`)||void 0,files:n})})())}if(r.files.length&&!navigator.canShare({files:r.files}))throw new G(`unsupported`,B(`这台设备无法分享这类文件`));try{await navigator.share(r.files.length?r:{title:r.title,text:r.text,url:r.url})}catch(e){if(e instanceof DOMException&&e.name===`AbortError`)return;throw new G(`failed`,L(B(`分享`),e))}},"device.vibrate":(e,t)=>{let n=t[0];if(typeof n!=`number`||!Number.isInteger(n)||n<1||n>5e3)throw new G(`invalid`,B(`应为 1 到 5000 毫秒`));if(!H.vibrate)throw new G(`unsupported`,B(`这台设备无法震动`));if(h===`ios`||h===`harmony`)return X(B(`震动`),U.vibrate({ms:n}));navigator.vibrate(n)},"device.keepAwake":async({at:e,awake:t},n)=>{let r=n[0];if(typeof r!=`boolean`)throw new G(`invalid`,B(`应为 true 或 false`));if(!H.keepAwake)throw new G(`unsupported`,B(`这台设备无法保持亮屏`));if(e.place===`background`)throw new G(`unsupported`,B(`后台无法保持亮屏`));if(t.on=r,!r)return t.lock?.release();(!t.lock||t.lock.released)&&await X(B(`保持亮屏`),Yn(t))},"device.location":async({may:e})=>{if(!e(`location`))throw K(`location`);if(!H.location)throw new G(`unsupported`,B(`这台设备无法获取位置`));let t=await X(B(`获取位置`),Gn());if(!t)throw new G(`forbidden`,B(h===null?`未允许获取位置，请检查浏览器和系统的定位设置`:`未允许 NextTodo 获取位置，可在系统设置中允许`));return t},"device.record":async({may:e,tapped:t,plugin:n,frame:r,signal:i},a)=>{if(!e(`microphone`))throw K(`microphone`);if(!H.record)throw new G(`unsupported`,B(`这台设备无法录音`));let o=Zn(a[0]);if(t(),pt())throw new G(`conflict`,B(`已在录音`));let s=await X(B(`录音`),j(n.id,o,i));if(!s)throw new G(`forbidden`,B(h===null?`未允许使用麦克风，请检查浏览器和系统的麦克风设置`:`未允许 NextTodo 使用麦克风，可在系统设置中允许`));Xn.set(r,s)},"device.calendars":async({may:e,at:t})=>{if(!e(`calendar`))throw K(`calendar`);if(!H.calendar)throw new G(`unsupported`,B(`这台设备无法读取系统日历`));let{calendars:n}=await X(B(`读取系统日历`),er(t.place!==`background`));if(!n)throw tr();return n},"device.events":async({may:e},t)=>{if(!e(`calendar`))throw K(`calendar`);if(!H.calendar)throw new G(`unsupported`,B(`这台设备无法读取系统日历`));let{events:n,gone:r}=await X(B(`读取系统日历`),U.systemEvents(Qn(t[0])));if(r)throw new G(`not_found`,B(`系统中已没有这个日历`));if(!n)throw tr();let i=e=>typeof e==`string`?{date:e}:{date:F(new Date(e)),time:ht(new Date(e))};return n.map(({start:e,end:t,...n})=>({...n,start:i(e),end:i(t)}))},"device.recorded":({frame:e})=>{let t=Xn.get(e);if(!t)throw new G(`not_found`,B(`没有在录音`));return t.file},"device.stopRecording":({frame:e},t)=>Xn.get(e)?.end(t[0]===!0)},rr=[301,302,303,307,308],ir=20;function ar(e,t,n){let r=t===303?e.method!==`GET`&&e.method!==`HEAD`:t<303&&e.method===`POST`,i=[...r?[`content-encoding`,`content-language`,`content-location`,`content-type`]:[],...n.origin===new URL(e.url).origin?[]:[`authorization`]];return{...e,url:n.href,headers:e.headers.filter(([e])=>!i.includes(e)),...r&&{method:`GET`,body:new ArrayBuffer(0)}}}function or(e){try{return new TextDecoder(`utf-8`,{fatal:!0}).decode(Uint8Array.from(e,e=>e.charCodeAt(0)))}catch{return e}}async function sr(e,t){for(let n=0;;n++){let r=await t(e),i=rr.includes(r.status)?r.headers.find(([e])=>e===`location`)?.[1]:void 0;if(i===void 0||e.redirect===`manual`)return{...r,url:e.url,redirected:n>0};let a=gn(or(i),e.url);if(!a||e.redirect===`error`||n===ir)throw new G(`failed`,B(`{{site}} 将请求转到了别处`,{site:new URL(e.url).hostname}));e=ar(e,r.status,a)}}var cr=4,lr=0,ur=[];async function dr(e){lr<cr?lr++:await new Promise(e=>ur.push(e));try{return await e()}finally{let e=ur.shift();e?e():lr--}}var fr={400:`invalid`,403:`forbidden`,413:`invalid`,429:`too_fast`};async function pr(e,{url:t,method:n,headers:r,body:i},a){let o=await v(new Blob([JSON.stringify({plugin:e,url:t,method:n,headers:r}),`
`,i]),a).catch(e=>{throw e instanceof O?new G(fr[e.status]??`failed`,L(B(`请求网站`),e)):e}),s=new Uint8Array(await o.arrayBuffer()),c=s.indexOf(10);return{...JSON.parse(new TextDecoder().decode(s.subarray(0,c))),body:s.slice(c+1).buffer}}function mr(e){let t=e;if(typeof t?.url!=`string`||!gn(t.url)||!Array.isArray(t.headers)||!(t.body instanceof ArrayBuffer))throw new G(`invalid`,B(`请求无效`));if(t.body.byteLength>20971520)throw new G(`invalid`,B(`请求的内容最大 20 MB`));return t}var hr=new WeakMap,gr={fetch:async({plugin:e,frame:t,signal:n,may:r},i)=>{if(!r(`network`))throw K(`network`);if(!H.fetch)throw new G(`unsupported`,B(`网页的本机模式无法代为请求网站`));let[a,o]=[i[0],mr(i[1])],s=new AbortController,c=()=>s.abort();n.addEventListener(`abort`,c);let l=hr.get(t)??new Map;hr.set(t,l.set(a,s));try{return await sr(o,t=>dr(()=>pr(e.id,t,s.signal)))}finally{n.removeEventListener(`abort`,c),l.delete(a)}},"fetch.stop":({frame:e},t)=>hr.get(e)?.get(t[0])?.abort()},_r={"files.attach":async({plugin:e,user:t,files:n,store:r,may:i,live:a,writing:o,commit:s},c)=>{if(o(),await Z(e.id),!i(`attach`))throw K(`attach`);let[l,u,d]=[q(c[0],36),c[1],c[2]];if(!(u instanceof Blob)||typeof d!=`string`)throw new G(`invalid`,B(`应为事项 ID、文件和名字`));if(!a())return;let f=()=>!e.scope||I(r.getView().all,t.id,e.id,!0,e.scope).tasks.some(e=>e.id===l),p=()=>new G(`forbidden`,B(`插件只能修改选定的文件夹中的事项`));if(!f())throw p();let m=``,[h]=Ae([new File([u],d,{type:u.type})],r.getView().board.attachments(l).map(e=>e.name),e=>m=e);if(!h)throw new G(`invalid`,m);let g=await sn(h).catch(e=>{throw e instanceof E?new G(`invalid`,e.message):e});if(await n.keep(h.id,g).catch(e=>{throw new G(`failed`,L(B(`添加附件`),e))}),!a())return void Ee(t.id,[h.id]);try{if(!f())throw p();s(en([{id:h.id,name:h.name,type:h.type,size:g.size}],{task_id:l}))}catch(e){throw Ee(t.id,[h.id]),e}return h.id},"files.read":async({plugin:e,user:t,files:n,store:r,may:i},a)=>{let o=q(a[0],36),s=()=>I(r.getView().all,t.id,e.id,i(`read`),e.scope).attachments.find(e=>e.id===o),c=s();if(!c)throw new G(`not_found`,B(`附件不存在`));let l=await Y(B(`读取附件`),n.blob(c));if(s()?.file!==c.file)throw new G(`not_found`,B(`附件不存在`));return l},"files.open":({tapped:e},t)=>{e();let{accept:n=``,multiple:r=!1}=typeof t[0]==`object`&&t[0]!==null?t[0]:{};if(typeof n!=`string`||typeof r!=`boolean`)throw new G(`invalid`,B(`选项应为 {accept, multiple}`));return X(B(`选择文件`),Lt(n,r))},"files.save":async({signal:e,tapped:t},n)=>{t();let r=n[0];if(!(r instanceof Blob))throw new G(`invalid`,B(`应为文件和名字`));let i={id:c(),name:q(n[1],255),type:r.type||`application/octet-stream`};await X(B(`保存文件`),Yt(i,r,e))}};function vr({plugin:e,may:t},n){if(!t(`read`)||e.scope)throw new G(`forbidden`,B(`插件无读写筛选的权限`));if(n!==`next`&&n!==`calendar`)throw new G(`invalid`,B(`页面应为 next 或 calendar`));return n}var yr={"filter.get":(e,t)=>Pt(Oe(e.store.getView().board,vr(e,t[0]))),"filter.set":async(e,t)=>{let n=vr(e,t[0]),r=await Wt(t[1]);if(!r.ok)throw new G(`invalid`,r.message);e.live()&&ft(e.user.id,n,{...C,...ot(e.store.getView().board,r.value)})}},br=2592e6;function xr(e){let t=(e,t)=>typeof e==`string`&&e.trim()!==``&&[...e].length<=t&&!/[\n\r]/.test(e),n=Array.isArray(e)?e:[null],r=n.flatMap(e=>e&&t(e.action,32)&&t(e.title,20)?[{action:e.action,title:e.title}]:[]);if(r.length<n.length||r.length>2||new Set(r.map(e=>e.action)).size<r.length)throw new G(`invalid`,B(`通知的按钮应为最多两个 {action, title}：action 1 到 32 个字、不重复，title 1 到 20 个字，各一行`));return r}function Sr(e,t){let{page:n,item:r}=t??{},i=q(n,100);if(!e.pages?.some(e=>e.id===i))throw new G(`not_found`,B(`plugin.json 中没有通知要打开的页面“{{page}}”`,{page:i}));return{page:i,...r!==void 0&&{item:q(r,64)}}}function Cr({may:e}){if(!e(`notify`))throw new G(`forbidden`,B(`插件无发送通知的权限`));if(!H.notify)throw new G(`unsupported`,B(`这台设备无法发送通知`))}var wr={"notify.list":e=>(Cr(e),xe(e.user.id,e.plugin.id,e.k.generation)),"notify.cancel":async(e,t)=>{Cr(e),e.writing();let n=q(t[0],64);if(await Z(e.plugin.id),e.signal.aborted)throw e.signal.reason;if(e.live())return Pe(e.user.id,e.plugin.id,n)},"notify.schedule":async(e,t)=>{Cr(e),e.writing();let{plugin:n,k:r,m:i,user:a,live:o,signal:s}=e,c=t[0]??{},[l,u]=[q(c.id,64),q(c.title,100)],d=c.body===void 0||c.body===``?``:q(c.body,500),f=c.actions===void 0?void 0:xr(c.actions);if(f?.length&&!i.background)throw new G(`invalid`,B(`带按钮的通知要有后台：点按钮时交给后台`));for(let[e,t]of[[`card`,c.card],[`window`,c.window]])if(t!==void 0&&typeof t!=`boolean`)throw new G(`invalid`,B(`{{name}} 应为 true 或 false`,{name:e}));let p=c.open===void 0?void 0:Sr(i,c.open),m=Date.now();if(typeof c.at!=`number`||!Number.isInteger(c.at)||c.at>m+br)throw new G(`invalid`,B(`时间应为 30 天以内的 Unix 毫秒`));if(await Z(n.id),s.aborted)throw s.reason;if(!o())return;let h={plugin:n.id,generation:r.generation,id:l,at:c.at,title:u,body:d,...f?.length&&{actions:f},...c.card===!1&&{card:!1},...c.window===!0&&{window:!0},...p&&{open:p}};if(!_(a.id,h))throw new G(`invalid`,B(`每个插件最多排队 {{count}} 条通知`,{count:20}))}},Tr=e=>e.html===void 0?e:{...e,html:ke(e.html)};async function Er(e,t,n){let r=e=>[e,...e.later??[]].some(e=>e.html!==void 0),i=n.some(r)?await Y(B(`读取插件包`),S(e,t)):``;return n.sort((e,t)=>e.name<t.name?-1:1).map(e=>({...Tr(e),...e.later&&{later:e.later.map(Tr)},...i&&r(e)&&{css:i}}))}async function Dr({files:e,store:t},n=()=>!0){let{board:r}=t.getView(),i=r.snapshot.plugin_cards.filter(n),a=k(r,R()).map(t=>Er(e,t,i.filter(e=>e.plugin===t.id)));return(await Promise.all(a)).flat()}function Or({plugin:e,may:t}){if(!t(`read`))throw new G(`forbidden`,B(`插件无读取其他插件数据的权限`));if(e.scope)throw new G(`forbidden`,B(`插件的“可读写”设为“指定文件夹”时，无法读取其他插件的数据`))}function kr(e,t){Or(e);let n=q(t,200),{plugins:r,plugin_data:i}=e.store.getView().board.snapshot;return r.some(e=>e.id===n&&e.package)?i.filter(e=>e.plugin===n&&e.key.startsWith(`public:`)):[]}var Ar={"plugins.keys":(e,t)=>kr(e,t[0]).map(e=>e.key),"plugins.get":(e,t)=>kr(e,t[0]).find(e=>e.key===t[1])?.value,"plugins.cards":async e=>(Or(e),Dr(e)),"plugins.card":async(e,t)=>{let[n,r]=[q(t[0],200),q(t[1],32)];return n!==e.plugin.id&&Or(e),(await Dr(e,e=>e.plugin===n&&e.name===r)).at(0)}},jr=({store:e,plugin:t})=>e.getView().board.snapshot.plugin_data.filter(e=>e.plugin===t.id&&!e.key.startsWith(`nt:`)),Mr=({user:e,plugin:t,k:n})=>_e(e.id,t.id,n.generation);function Nr(e){if(e===void 0||!_n(e))throw new G(`invalid`,B(`值应为 JSON`));if(e===null)throw new G(`invalid`,B(`值不能为 null，删除请用 remove`))}async function Pr({plugin:e,k:t,live:n,writing:r,commit:i},a,o){let s=q(a,200);if(s.startsWith(`nt:`))throw new G(`invalid`,B(`{{OWN_KEYS}} 开头的键由 NextTodo 使用`,{OWN_KEYS:`nt:`}));r(),await Z(e.id),n()&&i([{op:`plugin.set`,plugin:e.id,generation:t.generation,key:s,value:o}])}var Fr={"storage.get":(e,[t])=>jr(e).find(e=>e.key===t)?.value,"storage.keys":e=>jr(e).map(e=>e.key),"storage.set":(e,[t,n])=>(Nr(n),Pr(e,t,n)),"storage.remove":(e,[t])=>Pr(e,t,null),"device.storage.get":(e,[t])=>Mr(e).get(q(t,200)),"device.storage.keys":e=>Mr(e).keys(),"device.storage.remove":(e,[t])=>{e.writing(),e.live()&&Mr(e).remove(q(t,200))},"device.storage.set":(e,[t,n])=>{e.writing();let r=q(t,200);if(Nr(n),Mr(e).sizeWith(r,n)>20480)throw new G(`invalid`,B(`这台设备上的数据不可超过 20 KB`));if(e.live())try{Mr(e).set(r,n)}catch(e){throw e instanceof DOMException&&e.name===`QuotaExceededError`?new G(`failed`,B(`这台设备的存储空间已满`)):e}}};function Ir(e){if(!Array.isArray(e)||!e.length||e.length>100)throw new G(`invalid`,B(`选项应为 1 到 100 个 {value, label}`));let t=e.map(e=>[q(e?.value,200),q(e?.label,100)]);if(new Set(t.map(([e])=>e)).size<t.length)throw new G(`invalid`,B(`选项的 value 不能重复`));return t}function Lr(e,t){let n=e,[r,i,a,o]=[n?.x,n?.y,n?.width,n?.height];if(![r,i,a,o].every(e=>typeof e==`number`&&Number.isFinite(e)))throw new G(`invalid`,B(`at 应为插件中的一个元素`));return{x:t.x+r,y:t.y+i,width:a,height:o}}var Rr=102400;function zr(e){if(!_n(e))throw new G(`invalid`,B(`值应为 JSON`));if(new TextEncoder().encode(JSON.stringify(e)).length>Rr)throw new G(`invalid`,B(`值不可超过 100 KB`));return e}function Br(e){let t=e,[n,r]=[t?.color??null,t?.icon??null],i=ue(n);if(n!==null&&!i)throw new G(`invalid`,B(`color 应为文件夹的颜色：预设的名字或 #rrggbb`));if(r!==null&&(typeof r!=`string`||!ye(r)))throw new G(`invalid`,B(`icon 应为文件夹的图标之一`));return{name:q(t?.name,100),look:{color:i,icon:r}}}function Vr(e,t,n,r){let i=n??{};switch(t){case`next`:if(!V(e,`next`))throw new G(`not_found`,B(`这台设备上没有启用“接下来”`));return`/`;case`done`:return`/done`;case`calendar`:if(!V(e,`calendar`))throw new G(`not_found`,B(`这台设备上没有启用日历`));return i.date===void 0?`/calendar`:f(J(i.date,D));case`search`:return dn(i.text===void 0||i.text===``?``:q(i.text,200));case`page`:{let[t,n]=[q(i.id,100),i.plugin===void 0?r:q(i.plugin,200)];if(!k(e,R()).some(e=>e.id===n&&e.package.manifest.pages?.some(e=>e.id===t)))throw new G(`not_found`,B(`这台设备上没有这个插件页面`));return re(n,t,i.item===void 0?void 0:q(i.item,64))}case`plugin`:{let t=q(i.id,200);if(!e.snapshot.plugins.some(e=>e.id===t&&e.package))throw new G(`not_found`,B(`未安装该插件`));return he(e,t)}case`shortcut`:{let[t,n]=[q(i.id,100),i.plugin===void 0?r:q(i.plugin,200)];if(!k(e,R()).some(e=>e.id===n&&e.package.manifest.shortcuts?.some(e=>e.id===t)))throw new G(`not_found`,B(`这台设备上没有这个快捷入口`));return Xt(location.pathname,{plugin:n,shortcut:t,...i.item!==void 0&&{item:q(i.item,64)}})}default:throw new G(`invalid`,B(`页面应为 next、calendar、done、search、page、plugin 或 shortcut`))}}var Hr=[`done`,`unlock`,`clear`],Ur=new WeakMap,Wr={"ui.toast":({snack:e},t)=>xt?U.toast({text:q(t[0],200)}):e(q(t[0],200)),"ui.confirm":({m:e,confirm:t},n)=>t({title:z(e.name),body:q(n[0],500),ok:B(`确定`)}),"ui.open":({board:e,navigate:t,select:n},r)=>{let i=q(r[0],36);if(e.task(i))return n(i);if(e.hasFolder(i)&&e.shows(i,`tree`))return t(be(i));throw new G(`not_found`,B(`事项或文件夹不存在`))},"ui.pickTask":({ask:e})=>e(e=>({kind:`task`,done:e})),"ui.pickFolder":({ask:e})=>e(e=>({kind:`folder`,done:e})),"ui.pickDate":({ask:e},t)=>{let n=t[0]?.value,r=n===void 0?void 0:J(n,D);return e(e=>({kind:`date`,value:r,done:e}))},"ui.pickLook":({ask:e},t)=>{let n=Br(t[0]);return e(e=>({kind:`look`,...n,done:e}))},"ui.choose":({ask:e,frame:t},n)=>{let r=Ir(n[0]),i=n[1],a=Lr(i?.at,t.getBoundingClientRect()),o=typeof i?.value==`string`?i.value:void 0;return e(e=>({kind:`choice`,items:r,value:o,at:a,frame:t,done:e}))},"ui.pickTime":({ask:e,frame:t},n)=>{let r=n[0],i=Lr(r?.at,t.getBoundingClientRect()),a=r?.value===void 0||r.value===``?``:J(r.value,Gt);return e(e=>({kind:`time`,value:a,optional:r?.optional===!0,at:i,frame:t,done:e}))},"ui.dialog":({ask:e,at:t,m:n},r)=>{if(t.place===`background`)throw new G(`unsupported`,B(`后台无法打开对话框`));let i=q(r[0],64);if(!n.dialogs?.some(e=>e.id===i))throw new G(`not_found`,B(`plugin.json 的 dialogs 中没有 {{id}}`,{id:i}));let a=r[1],o=q(a?.title,100),s=a?.args===void 0?void 0:zr(a.args);return e(e=>({kind:`dialog`,id:i,title:o,args:s,done:e}))},"ui.showKeyboard":({frame:e,at:t})=>{if(h===`android`&&(document.activeElement!==null&&document.activeElement!==document.body||[`panel`,`settings`,`background`].includes(t.place)||e.focus({preventScroll:!0}),document.activeElement===e))return U.showKeyboard()},"ui.openUrl":async({m:e,at:t,signal:n,confirm:r,live:i},a)=>{let o=q(a[0],2e3),s=mn(o);if(s===null||s===`file:`||pn.includes(s))throw new G(`invalid`,B(`无法打开此链接：应为网址，或其他应用的链接`));if(t.place===`background`)throw new G(`unsupported`,B(`后台无法打开网页`));let c=z(e.name);if(!/^https?:$/.test(s))return void await r({title:B(`用其他应用打开此链接？`),body:B(`“{{name}}”请求打开此链接，将交给系统，由对应的应用打开。`,{name:c}),detail:o,ok:B(`打开`),link:o});await r({title:B(`打开网页？`),body:B(`“{{name}}”请求打开 {{url}}`,{name:c,url:o}),ok:B(`打开`)})&&!n.aborted&&i()&&window.open(o,`_blank`,`noopener`)},"ui.close":({onClose:e},t)=>{if(!e)throw new G(`unsupported`,B(`仅对话框可关闭自身`));return e(t[0]===void 0?void 0:zr(t[0]))},"ui.go":({plugin:e,at:t,store:n,opening:r},i)=>{if(t.place===`background`)throw new G(`unsupported`,B(`后台无法打开页面`));return r(Vr(n.getView().board,i[0],i[1],e.id))},"ui.quickAdd":({at:e,user:t,store:n,opening:r},i)=>{if(e.place===`background`)throw new G(`unsupported`,B(`后台无法打开快速添加`));let a=i[0],o=a?.text===void 0||a.text===``?``:q(a.text,1e4),s=a?.folder===void 0||a.folder===null?a?.folder:q(a.folder,36),c=n.getView().board;if(s&&!(c.hasFolder(s)&&c.shows(s,`tree`)))throw new G(`not_found`,B(`文件夹不存在`));if(s&&c.archived(s))throw new G(`invalid`,B(`文件夹已归档，不能添加事项`));if(s!==void 0&&!c.editable(s))throw new G(`forbidden`,B(`只读的文件夹中不能添加事项`));let l=s===void 0&&!V(c,`next`)?null:s;return T(t.id,o,l),r(`${l===void 0?`/`:be(l)}?add`)},"ui.swipe":({plugin:e,at:t,board:n,all:r,context:i,taskActions:a,frame:o,snack:s,may:c,swiped:l},u)=>{if(t.place===`background`)throw new G(`unsupported`,B(`后台无法滑动事项`));let d=q(u[0],36),f=u[1];if(f!==`left`&&f!==`right`)throw new G(`invalid`,B(`方向应为 left 或 right`));let p=Lr(u[2]?.at,o.getBoundingClientRect()),m=n.task(d);if(!m||!I(r,n.me,e.id,c(`read`),e.scope).tasks.some(e=>e.id===d))throw new G(`not_found`,B(`事项不存在`));let h=i.swipe[f];if(h){if(h===`copy`)return a.copyTitle(m);if(h!==`more`&&!n.editable(m.folder_id))return s(n.viewed(m.folder_id)?B(`只能查看插件的文件夹，不能修改`):B(`只能查看该共享文件夹，不能修改`));if(h===`done`)return m.paused?void 0:a.toggle(m);if(h===`delete`)return a.remove(m);if(h===`star`)return a.star(m);h===`reschedule`&&m.done_at!==null||h===`move`&&!n.shows(m.folder_id,`tree`)||l({task:d,how:h,at:p})}},"ui.sound":async({plugin:e,k:t,m:n,files:r,frame:i,signal:a},o)=>{if(Hr.includes(o[0]))return m({[o[0]]:!0});let s=n.sounds?.find(e=>e.id===o[0]);if(!s)throw new G(`invalid`,B(`音效应为 done、unlock、clear，或 plugin.json 的 sounds 中的一个`));let c=o[1]?.loop===!0?a:void 0,l=Ur.get(i)??{last:0,stops:new Map};Ur.set(i,l);let u=++l.last,d=await Ve(e.id,`${t.file} ${s.file}`,async()=>(await me(r,t.file)).get(s.file),{of:s.loudness,loop:c,ended:()=>l.stops.delete(u)}).catch(e=>{throw e instanceof DOMException?new G(`failed`,B(`无法播放 {{file}}`,{file:s.file})):e});return l.stops.set(u,d),u},"ui.stopSound":({frame:e},t)=>Ur.get(e)?.stops.get(t[0])?.()},Gr={...Cn,...An,...zn,...Bn,...Un,...nr,...gr,..._r,...yr,...wr,...Ar,...Fr,...Wr},Kr=`(function() {
	// src/chosen-face.ts
	const faceOf = ({ family, url, ...is }, display) => new FontFace(family, \`url(\${JSON.stringify(url)})\`, {
		display,
		...is
	});
	// src/error-events.ts
	/** What error event \`e\` has to tell of: nothing for one without an error, of a script of another origin, nor for the ResizeObserver's
	* notice that some sizes are told in the next frame, which some phones' WebViews give in words as the error. */
	const thrown = (e) => e.message.startsWith("ResizeObserver loop") ? null : e.error;
	// src/zoned-date.ts
	const QUARTER = 9e5;
	const DAY = 864e5;
	/** What is read as the time here: a date with or without a time, but for an ISO date alone, which is in UTC. */
	const WRITTEN = /^(\\d{4})([-/])(\\d{1,2})\\2(\\d{1,2})(?:[T ](\\d{1,2}):(\\d{2})(?::(\\d{2})(\\.\\d+)?)?)?$/;
	const ISO_DATE = /^\\d{4}-\\d{2}-\\d{2}$/;
	/** From here on, the local time of \`realm\` is that of \`zone\`, one its \`Intl\` knows, as if the device were there. */
	function goBy(zone, realm = globalThis) {
		const { Date: Real, Intl: intl } = realm;
		const Format = intl.DateTimeFormat;
		const real = Real.prototype;
		const { getTime, setTime, toUTCString } = real;
		const { parse } = Real;
		const offsets = new Format("en-US", {
			timeZone: zone,
			timeZoneName: "longOffset"
		});
		const known = /* @__PURE__ */ new Map();
		/** How far ahead of UTC the zone is at \`ms\`. */
		const ahead = (ms) => {
			const quarter = Math.floor(ms / QUARTER);
			let offset = known.get(quarter);
			if (offset === void 0) {
				const [, sign, h, m, s = 0] = /GMT([+-])(\\d+):(\\d+)(?::(\\d+))?/.exec(offsets.format(quarter * QUARTER)) ?? [];
				offset = sign ? (sign === "-" ? -1 : 1) * (+h * 3600 + +m * 60 + +s) * 1e3 : 0;
				if (known.size >= 1e4) known.clear();
				known.set(quarter, offset);
			}
			return offset;
		};
		/** The moment the zone's clocks read \`wall\`, given as if they were UTC's; of a time they skip, as long after it as
		* they skip, and of one they go through twice, the first, as \`Date\` has it. */
		const moment = (wall) => {
			if (Number.isNaN(wall)) return wall;
			const [before, after] = [ahead(wall - DAY), ahead(wall + DAY)];
			return ahead(wall - before) !== before && ahead(wall - after) === after ? wall - after : wall - before;
		};
		/** What the zone's clocks read at \`date\`, as UTC's of the date given back. */
		const wall = (date) => {
			const ms = getTime.call(date);
			return new Real(Number.isNaN(ms) ? ms : ms + ahead(ms));
		};
		for (const field of [
			"FullYear",
			"Month",
			"Date",
			"Hours",
			"Minutes",
			"Seconds",
			"Milliseconds"
		]) {
			real[\`get\${field}\`] = function() {
				return wall(this)[\`getUTC\${field}\`]();
			};
			real[\`set\${field}\`] = function(...to) {
				const at = field === "FullYear" && Number.isNaN(getTime.call(this)) ? new Real(0) : wall(this);
				at[\`setUTC\${field}\`](...to);
				return setTime.call(this, moment(at.getTime()));
			};
		}
		real.getDay = function() {
			return wall(this).getUTCDay();
		};
		real.getTimezoneOffset = function() {
			return (getTime.call(this) - wall(this).getTime()) / 6e4;
		};
		const named = new Format("en-US", {
			timeZone: zone,
			timeZoneName: "long"
		});
		/** \`Thu Dec 24 2026\` and \`18:30:00 GMT+0800 (China Standard Time)\`; the one text of a date that is none. */
		const written = (date) => {
			const at = wall(date);
			if (Number.isNaN(at.getTime())) return [toUTCString.call(at)];
			const [, day, d, month, year, clock] = /^(\\w+), (\\d+) (\\w+) (\\S+) (\\S+)/.exec(toUTCString.call(at));
			const minutes = Math.floor((at.getTime() - getTime.call(date)) / 6e4);
			const two = (n) => \`\${Math.floor(n)}\`.padStart(2, "0");
			const offset = \`\${minutes < 0 ? "-" : "+"}\${two(Math.abs(minutes) / 60)}\${two(Math.abs(minutes) % 60)}\`;
			const name = named.formatToParts(getTime.call(date)).find((p) => p.type === "timeZoneName").value;
			return [\`\${day} \${month} \${d} \${year}\`, \`\${clock} GMT\${offset} (\${name})\`];
		};
		real.toString = function() {
			return written(this).join(" ");
		};
		real.toDateString = function() {
			return written(this)[0];
		};
		real.toTimeString = function() {
			return written(this).at(-1);
		};
		const here = (options) => ({
			...options,
			timeZone: options?.timeZone ?? zone
		});
		for (const f of [
			"toLocaleString",
			"toLocaleDateString",
			"toLocaleTimeString"
		]) {
			const was = real[f];
			real[f] = function(locales, options) {
				return was.call(this, locales, here(options));
			};
		}
		intl.DateTimeFormat = new Proxy(Format, {
			construct: (_, [locales, options]) => new Format(locales, here(options)),
			apply: (_, __, [locales, options]) => new Format(locales, here(options))
		});
		Real.parse = (text) => {
			const ms = parse(text);
			const [, year, , month, day, h = 0, m = 0, s = 0, fraction = 0] = !ISO_DATE.test(text) && WRITTEN.exec(text) || [];
			return year === void 0 || Number.isNaN(ms) ? ms : moment(Real.UTC(+year, +month - 1, +day, +h, +m, +s, +fraction * 1e3));
		};
		realm.Date = new Proxy(Real, {
			construct(_, given, target) {
				const [first] = given;
				const args = given.length > 1 ? [moment(Real.UTC(...given))] : typeof first === "string" ? [Real.parse(first)] : given;
				return Reflect.construct(Real, args, target);
			},
			apply: () => new Real().toString()
		});
		real.constructor = realm.Date;
	}
	// src/hold-zoom.ts
	/** Keeps what is on screen from being zoomed by Ctrl with the wheel, or with + and −: ArkWeb does so though the page is not to be
	* zoomed by gestures (docs/harmonyos.md#电脑). For the page, and for each plugin's frame, which alone hears what goes on in it. */
	function holdZoom() {
		addEventListener("wheel", (e) => e.ctrlKey && e.preventDefault(), { passive: false });
		addEventListener("keydown", (e) => e.ctrlKey && [
			"=",
			"+",
			"-"
		].includes(e.key) && e.preventDefault());
	}
	// src/ui/sideways.ts
	/** Whether a finger going sideways on \`e\` is for it: a field, the graph, a control dragged that way, or what scrolls. */
	function goesAlong(e) {
		if (e.matches("input, textarea, .graph-wrap, .seg")) return true;
		const { touchAction, overflowX } = getComputedStyle(e);
		return touchAction === "none" || e.scrollWidth > e.clientWidth && /auto|scroll/.test(overflowX);
	}
	/** Whether one on \`at\` in \`page\` is for that, or what it is in. */
	function keepsSideways(at, page) {
		for (let e = at; e && e !== page; e = e.parentElement) if (goesAlong(e)) return true;
		return false;
	}
	/** On an event of a finger something has taken for itself. By the event, which a plugin's frame has one of for its two scripts, and for what is in
	* a closed shadow root, where no one else can see what it is on. */
	const TAKEN = Symbol.for("nexttodo.taken");
	const taken = (e) => TAKEN in e;
	/** Whether this is WebKit on an iPhone or iPad. */
	const apple = () => CSS.supports("-webkit-touch-callout", "none");
	/** Whether a finger now \`dx\` and \`dy\` from where it touched goes sideways, not up or down; \`null\` while it can't be said yet, too near for it.
	* Chromium tells of its moves from 8 px on, and is to be told at the first of them whether it is taken (\`takeMoves\`). */
	function goesSideways(dx, dy) {
		const [x, y] = [Math.abs(dx), Math.abs(dy)];
		return x === y || Math.hypot(x, y) < (apple() ? 10 : 8) ? null : x > y;
	}
	/** Takes a finger's moves on \`el\` from the browser while they are \`ours\`, from the first it tells of. Chromium on a phone goes by them too,
	* though \`touch-action\` leaves it nothing to scroll that way: let go of at some speed, it flicks on unseen, and for half a second or more a
	* tap only stops that, no click coming of it. It then waits for this from the touch's start on, before it scrolls too: so only on what there is
	* something to swipe on, and not in WebKit, which does no such thing. Gives how to stop. */
	function takeMoves(el, ours) {
		if (apple()) return () => {};
		const move = (e) => ours() && e.preventDefault();
		el.addEventListener("touchmove", move, { passive: false });
		return () => el.removeEventListener("touchmove", move);
	}
	// src/plugins/sidebar-swipe.ts
	/** Listens for it, telling it by \`send\`; gives how to turn it on, or off again. */
	function sidebarSwipe(send) {
		let on = false;
		/** The finger down, and where; \`going\`, once it goes sideways for this. */
		let finger = null;
		let release;
		const over = (how, dx = 0) => {
			if (finger?.going) send({
				nt: "swipe",
				dx,
				how
			});
			finger = null;
		};
		addEventListener("pointerdown", (e) => {
			if (finger) return over("cancel");
			if (on && e.isPrimary && e.pointerType !== "mouse" && !taken(e)) finger = {
				id: e.pointerId,
				x: e.clientX,
				y: e.clientY,
				going: false
			};
		});
		addEventListener("pointermove", (e) => {
			if (finger?.id !== e.pointerId) return;
			const [dx, dy] = [e.clientX - finger.x, e.clientY - finger.y];
			if (!finger.going) {
				const sideways = goesSideways(dx, dy);
				if (sideways === null) return;
				if (!sideways || dx < 0 || taken(e) || keepsSideways(e.target, document.documentElement)) return void (finger = null);
				finger.going = true;
				send({
					nt: "swipe",
					dx: 0,
					how: "down"
				});
			}
			send({
				nt: "swipe",
				dx,
				how: "move"
			});
		});
		addEventListener("pointerup", (e) => finger?.id === e.pointerId && over("up", e.clientX - finger.x));
		addEventListener("pointercancel", (e) => finger?.id === e.pointerId && over("cancel"));
		return (to) => {
			on = to;
			document.documentElement.style.touchAction = to ? "pan-y pinch-zoom" : "";
			release?.();
			release = to ? takeMoves(document.documentElement, () => !!finger?.going) : void 0;
		};
	}
	// src/ui/way-out.ts
	/** By how much \`level\`, 100 being as it is, multiplies what is played: twice as loud to the ear takes 10 dB. */
	const gainOf = (level) => (level / 100) ** (Math.log2(10) / 2);
	/** Rounds off what would go over full, where it would crackle: as it is up to \`BEND\`, then rising ever less, short of \`FULL\`; for what
	* is up to \`REACH\` times full. */
	const BEND = .6;
	const REACH = 4;
	const rounded = (x) => Math.abs(x) <= BEND ? x : Math.sign(x) * (BEND + .35 * Math.tanh((Math.abs(x) - BEND) / .35));
	const CURVE = Float32Array.from({ length: 4097 }, (_, i) => rounded((i / 4096 * 2 - 1) * REACH));
	/** A way out of \`context\` that has what goes in as loud as \`level\`, times \`gain\`; and how to have it at another level. */
	function wayOut(context, level, gain = 1) {
		const way = new GainNode(context);
		let rounds;
		const rounding = () => {
			const small = new GainNode(context, { gain: 1 / REACH });
			small.connect(new WaveShaperNode(context, {
				curve: CURVE,
				oversample: "4x"
			})).connect(context.destination);
			return small;
		};
		const set = (level) => {
			way.gain.value = gain * gainOf(level);
			way.disconnect();
			way.connect(level > 100 ? rounds ??= rounding() : context.destination);
		};
		set(level);
		return {
			way,
			set
		};
	}
	// src/plugins/own-sounds.ts
	/** Has the page's sounds as loud as \`level\`, calling \`sounded\` once, as it first makes one; how to have them at another. */
	function takeOver(level, sounded) {
		let now = level;
		let told = false;
		const sounds = () => {
			if (!told) sounded();
			told = true;
		};
		/** Each context's way out, those a plugin is done with let go. */
		const ways = /* @__PURE__ */ new WeakMap();
		const contexts = /* @__PURE__ */ new Set();
		const { connect, disconnect } = AudioNode.prototype;
		let ours = false;
		const own = (f) => {
			ours = true;
			try {
				return f();
			} finally {
				ours = false;
			}
		};
		const out = (node, to) => {
			if (ours || !(to instanceof AudioDestinationNode) || !(node.context instanceof AudioContext)) return void 0;
			const { context } = node;
			let way = ways.get(context);
			if (!way) {
				way = own(() => wayOut(context, now));
				ways.set(context, way);
				contexts.add(new WeakRef(context));
			}
			return way.way;
		};
		Object.assign(AudioNode.prototype, {
			connect(to, ...at) {
				const way = out(this, to);
				if (!way) return connect.call(this, to, ...at);
				sounds();
				connect.call(this, way, ...at);
				return to;
			},
			disconnect(...from) {
				const way = out(this, from[0]);
				return disconnect.apply(this, way ? [way, ...from.slice(1)] : from);
			}
		});
		/** What each is set to by the plugin, which is what it finds; those whose sound goes into its Web Audio, whose way out has it. */
		const volumes = /* @__PURE__ */ new WeakMap();
		const routed = /* @__PURE__ */ new WeakSet();
		const taken = /* @__PURE__ */ new Set();
		const known = /* @__PURE__ */ new WeakSet();
		const media = HTMLMediaElement.prototype;
		const [volume, autoplay] = ["volume", "autoplay"].map((of) => Object.getOwnPropertyDescriptor(media, of));
		const asked = (e) => volumes.get(e) ?? 1;
		const apply = (e) => volume.set.call(e, routed.has(e) ? asked(e) : Math.min(1, asked(e) * gainOf(now)));
		/** Has \`e\`, about to play, as loud, in the page or not; heard from then, or once no longer muted. */
		const take = (e) => {
			if (known.has(e)) return;
			known.add(e);
			taken.add(new WeakRef(e));
			apply(e);
			for (const on of ["play", "volumechange"]) e.addEventListener(on, () => !e.paused && !e.muted && sounds());
		};
		Object.defineProperty(media, "volume", {
			...volume,
			get() {
				return asked(this);
			},
			set(v) {
				volume.set.call(this, v);
				volumes.set(this, Number(v));
				apply(this);
			}
		});
		const { play } = media;
		media.play = function() {
			take(this);
			return play.call(this);
		};
		Object.defineProperty(media, "autoplay", {
			...autoplay,
			set(on) {
				take(this);
				autoplay.set.call(this, on);
			}
		});
		document.addEventListener("play", (e) => e.target instanceof HTMLMediaElement && take(e.target), true);
		const { createMediaElementSource } = AudioContext.prototype;
		AudioContext.prototype.createMediaElementSource = function(e) {
			routed.add(e);
			apply(e);
			return createMediaElementSource.call(this, e);
		};
		return (level) => {
			now = level;
			for (const ref of contexts) {
				const context = ref.deref();
				if (context) own(() => ways.get(context).set(level));
				else contexts.delete(ref);
			}
			for (const ref of taken) {
				const e = ref.deref();
				if (e) apply(e);
				else taken.delete(ref);
			}
		};
	}
	// src/plugins/client.ts
	const start = JSON.parse(document.currentScript.dataset.nt);
	if (start.zone !== null) goBy(start.zone);
	if (start.held) holdZoom();
	const hex = (bytes) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
	/** A UUID of \`first\`, twelve digits, then the version and random bits, the variant's two in front. */
	function uuid(first, version) {
		const random = hex(10);
		const variant = (parseInt(random[3], 16) & 3 | 8).toString(16);
		return \`\${first.slice(0, 8)}-\${first.slice(8)}-\${version}\${random.slice(0, 3)}-\${variant}\${random.slice(4, 7)}-\${random.slice(7, 19)}\`;
	}
	crypto.randomUUID ??= () => uuid(hex(6), 4);
	/** How long the text waits for the phone's own fonts, which every frame reads anew: unseen, rather than change before
	* the user's eyes. */
	const FONTS_MS = 800;
	for (const chosen of start.faces) {
		const face = faceOf(chosen, "block");
		document.fonts.add(face);
		setTimeout(() => face.display = "swap", FONTS_MS);
	}
	const send = (m) => parent.postMessage(m, "*");
	const loud = takeOver(start.level, () => send({ nt: "sounded" }));
	/** The rules of the page's plain buttons and fields, as NextTodo draws its own (look.ts): after frame.css, before the
	* plugin's own styles. */
	const plain = document.head.appendChild(document.createElement("style"));
	function look({ dark, theme, controls, motion, variables, plain: rules, room }) {
		plain.textContent = rules;
		const root = document.documentElement;
		root.style.colorScheme = dark ? "dark" : "light";
		if (room) {
			root.style.padding = room;
			const fading = \`linear-gradient(#000 calc(100% - \${root.style.paddingBottom}), transparent)\`;
			root.style.setProperty("-webkit-mask-image", fading);
			root.style.setProperty("mask-image", fading);
		}
		Object.assign(root.dataset, {
			ntTheme: theme,
			ntControls: controls,
			ntMotion: motion,
			ntScheme: dark ? "dark" : "light"
		});
		for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);
	}
	look(start.look);
	/** Under the page, what is behind the frame in NextTodo's window, for the cards to frost; its pictures, by their URL
	* there, as this frame reads them. */
	let behind;
	let pictures = /* @__PURE__ */ new Map();
	function backdrop(b) {
		const own = new Map(Object.entries(b?.pictures ?? {}).map(([url, blob]) => [url, pictures.get(url) ?? URL.createObjectURL(blob)]));
		for (const [url, mine] of pictures) if (!own.has(url)) URL.revokeObjectURL(mine);
		pictures = own;
		behind ??= document.head.appendChild(document.createElement("style"));
		if (!b) return void (behind.textContent = "");
		let image = b.image;
		for (const [url, mine] of own) image = image.replaceAll(url, mine);
		behind.textContent = \`:root::before { content: ""; position: fixed; z-index: -1; pointer-events: none;
    left: \${-b.x}px; top: \${-b.y}px; width: \${b.width}px; height: \${b.height}px; background-color: \${b.color};
    background-image: \${image}; background-size: \${b.size}; background-position: \${b.position}; background-repeat: \${b.repeat}; }\`;
	}
	/** The theme's fonts added here, taken off for those of the next. */
	let faces = [];
	function fonts(files) {
		for (const f of faces) document.fonts.delete(f);
		faces = files.map((f) => new FontFace(f.family, f.bytes, {
			weight: f.weight,
			style: f.style
		}));
		for (const f of faces) document.fonts.add(f);
	}
	const waiting = /* @__PURE__ */ new Map();
	let calls = 0;
	function call(name, ...args) {
		const id = calls++;
		send({
			nt: "call",
			id,
			call: name,
			args
		});
		return new Promise((resolve, reject) => waiting.set(id, {
			resolve,
			reject
		}));
	}
	/** The answers that have no body, to \`HEAD\` none having one. */
	const BODILESS = [
		204,
		205,
		304
	];
	/** How many \`nt.fetch\` made so far, each stopped by its number. */
	let fetches = 0;
	/** \`nt.fetch\`: the browser's own reads what is asked for and makes the answer, only the request itself NextTodo's. */
	async function fetched(input, init) {
		const request = new Request(input, init);
		const { url, method, redirect, signal } = request;
		const asked = {
			url,
			method,
			redirect,
			headers: [...request.headers],
			body: await request.arrayBuffer()
		};
		if (signal.aborted) throw signal.reason;
		const n = fetches++;
		return new Promise((resolve, reject) => {
			const stop = () => {
				call("fetch.stop", n);
				reject(signal.reason);
			};
			signal.addEventListener("abort", stop, { once: true });
			call("fetch", n, asked).then(({ status, headers, body, url, redirected }) => {
				const response = new Response(method === "HEAD" || BODILESS.includes(status) ? null : body, {
					status,
					headers
				});
				resolve(Object.defineProperties(response, {
					url: { value: url },
					redirected: { value: redirected }
				}));
			}).catch(reject);
		});
	}
	const listeners = /* @__PURE__ */ new Map();
	const levels = [];
	/** As NextTodo shows them (host.tsx). */
	const MOST_LEVELS = 20;
	const told = () => send({
		nt: "levels",
		titles: levels.map((l) => l.title)
	});
	const handlers = /* @__PURE__ */ new Map();
	/** What \`e\`, thrown by the plugin, says. */
	const why = (e) => e instanceof Error ? e.message : String(e);
	async function run(id, action, args) {
		const handler = handlers.get(action);
		if (!handler) return send({
			nt: "ran",
			id,
			unhandled: true
		});
		send({
			nt: "running",
			id
		});
		try {
			send({
				nt: "ran",
				id,
				ok: await handler(args) ?? null
			});
		} catch (e) {
			send({
				nt: "ran",
				id,
				error: why(e)
			});
		}
	}
	/** Calls \`heard\` with \`value\`, and says so once all they do is done, or what went wrong in one, which is reported as anywhere else too. */
	async function hear(id, heard, value) {
		try {
			await Promise.all(heard.map((listener) => listener(value)));
			send({
				nt: "heard",
				id
			});
		} catch (e) {
			send({
				nt: "heard",
				id,
				error: why(e)
			});
			throw e;
		}
	}
	addEventListener("message", (e) => {
		if (e.source !== parent) return;
		const m = e.data;
		if (m.nt === "reply") {
			const w = waiting.get(m.id);
			waiting.delete(m.id);
			if ("error" in m) w?.reject(Object.assign(new Error(m.error.message), {
				name: "NtError",
				code: m.error.code
			}));
			else w?.resolve(m.ok);
			return;
		}
		if (m.nt === "look") return look(m.look);
		if (m.nt === "fonts") return fonts(m.fonts);
		if (m.nt === "backdrop") return backdrop(m.backdrop);
		if (m.nt === "loud") return loud(m.level);
		if (m.nt === "run") return void run(m.id, m.action, m.args);
		if (m.nt === "back") {
			const level = levels.pop();
			if (!level) return;
			told();
			return level.back();
		}
		unpressed(() => {
			if (m.event === "context") Object.assign(nt, { context: m.value });
			const heard = [...listeners.get(m.event) ?? []];
			if (m.id !== void 0) return void hear(m.id, heard, m.value);
			for (const listener of heard) listener(m.value);
		});
	});
	/** How long a press may hold events back: about as long as one that clicks takes. */
	const PRESS_MS = 500;
	let pressed;
	let held = [];
	/** Does \`f\` now, or once the press going on is over and its click through: a page drawn again as it hears of a change makes
	* what is under the press anew, and what is gone gets no click. Leaving a note for a button does both at once. */
	function unpressed(f) {
		if (pressed === void 0) f();
		else held.push(f);
	}
	function release() {
		clearTimeout(pressed);
		pressed = void 0;
		const waiting = held;
		held = [];
		for (const f of waiting) queueMicrotask(f);
	}
	const quietly = {
		capture: true,
		passive: true
	};
	addEventListener("pointerdown", () => {
		clearTimeout(pressed);
		pressed = setTimeout(release, PRESS_MS);
	}, quietly);
	for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => setTimeout(release), quietly);
	const nt = {
		context: start.context,
		on(event, listener) {
			const set = listeners.get(event) ?? /* @__PURE__ */ new Set();
			listeners.set(event, set.add(listener));
			return () => void set.delete(listener);
		},
		data: () => call("data"),
		apply: (ops) => call("apply", ops),
		id: () => uuid(Date.now().toString(16).padStart(12, "0"), 7),
		storage: {
			get: (key) => call("storage.get", key),
			set: (key, value) => call("storage.set", key, value),
			remove: (key) => call("storage.remove", key),
			keys: () => call("storage.keys")
		},
		badges: {
			set: (...args) => call("badges.set", ...args),
			list: () => call("badges.list")
		},
		marks: {
			set: (...args) => call("marks.set", ...args),
			list: (from, to) => call("marks.list", from, to)
		},
		cards: {
			set: (...args) => call("cards.set", ...args),
			list: () => call("cards.list"),
			pin: (name) => call("cards.pin", name)
		},
		sidebar: {
			set: (page, content) => call("sidebar.set", page, content),
			get: (page) => call("sidebar.get", page)
		},
		notify: {
			schedule: (n) => call("notify.schedule", n),
			cancel: (id) => call("notify.cancel", id),
			list: () => call("notify.list")
		},
		ui: {
			open: (id) => call("ui.open", id),
			toast: (text) => call("ui.toast", text),
			confirm: (text) => call("ui.confirm", text),
			pickTask: () => call("ui.pickTask"),
			pickFolder: () => call("ui.pickFolder"),
			pickDate: (options) => call("ui.pickDate", options),
			pickLook: (look) => call("ui.pickLook", look),
			choose: (options, { at, value }) => {
				const { x, y, width, height } = at.getBoundingClientRect();
				return call("ui.choose", options, {
					at: {
						x,
						y,
						width,
						height
					},
					value
				});
			},
			openUrl: (url) => call("ui.openUrl", url),
			close: (result) => call("ui.close", result),
			dialog: (id, { title, args }) => call("ui.dialog", id, {
				title,
				args
			}),
			showKeyboard: () => call("ui.showKeyboard"),
			pickTime: ({ at, value, optional }) => {
				const { x, y, width, height } = at.getBoundingClientRect();
				return call("ui.pickTime", {
					at: {
						x,
						y,
						width,
						height
					},
					value,
					optional
				});
			},
			onBack: (back, { title } = {}) => {
				if (levels.length === MOST_LEVELS) throw Object.assign(/* @__PURE__ */ new Error(nt.context.language === "zh" ? "最多 20 层" : "At most 20 levels"), {
					name: "NtError",
					code: "invalid"
				});
				const level = {
					back,
					title: title ?? null
				};
				levels.push(level);
				told();
				return () => {
					if (!levels.includes(level)) return;
					levels.splice(levels.indexOf(level), 1);
					told();
				};
			},
			sidebarSwipe: sidebarSwipe(send),
			go: (...to) => call("ui.go", ...to),
			quickAdd: (options) => call("ui.quickAdd", options),
			sound: (async (sound, options) => {
				const n = await call("ui.sound", sound, options ?? {});
				return { stop: () => void call("ui.stopSound", n) };
			}),
			swipe: (task, side, { at }) => {
				const { x, y, width, height } = at.getBoundingClientRect();
				return call("ui.swipe", task, side, { at: {
					x,
					y,
					width,
					height
				} });
			}
		},
		filter: {
			get: (page) => call("filter.get", page),
			set: (page, filter) => call("filter.set", page, filter)
		},
		actions: { handle: (id, handler) => void handlers.set(id, handler) },
		fetch: fetched,
		history: (options) => call("history", options ?? {}),
		undo: (batch) => call("undo", batch),
		files: {
			read: (attachment) => call("files.read", attachment),
			attach: (task, file, name) => call("files.attach", task, file, name),
			open: (options) => call("files.open", options ?? {}),
			save: (file, name) => call("files.save", file, name)
		},
		device: {
			copy: (text) => call("device.copy", text),
			paste: () => call("device.paste"),
			share: (data) => call("device.share", data),
			vibrate: (ms) => call("device.vibrate", ms),
			keepAwake: (on) => call("device.keepAwake", on),
			location: () => call("device.location"),
			calendars: () => call("device.calendars"),
			events: (of) => call("device.events", of),
			record: async (options) => {
				await call("device.record", options ?? {});
				return {
					file: call("device.recorded"),
					stop: () => void call("device.stopRecording", true),
					cancel: () => void call("device.stopRecording", false)
				};
			},
			storage: {
				get: (key) => call("device.storage.get", key),
				set: (key, value) => call("device.storage.set", key, value),
				remove: (key) => call("device.storage.remove", key),
				keys: () => call("device.storage.keys")
			}
		},
		dates: {
			next: (repeat, due, today) => call("dates.next", repeat, due, today),
			times: (due, from, to) => call("dates.times", due, from, to),
			day: (date) => call("dates.day", date)
		},
		ai: {
			complete: (request) => call("ai.complete", request),
			available: () => call("ai.available")
		},
		auth: {
			redirect: start.redirect,
			signIn: (url) => call("auth.signIn", url)
		},
		backup: () => call("backup"),
		plugins: {
			keys: (plugin) => call("plugins.keys", plugin),
			get: (plugin, key) => call("plugins.get", plugin, key),
			cards: () => call("plugins.cards")
		},
		format: {
			date: (date) => call("format.date", date),
			due: (due, countdown) => call("format.due", due, countdown ?? false),
			markdown: (text) => call("format.markdown", text)
		}
	};
	Object.assign(nt.format, {
		toggle: ((...of) => call("format.toggle", ...of)),
		looks: ((text) => call("format.looks", text))
	});
	Object.assign(nt.plugins, { card: ((...of) => call("plugins.card", ...of)) });
	Object.defineProperty(globalThis, "nt", { value: nt });
	let active = 0;
	const said = () => {
		active = Date.now();
		send({ nt: "active" });
	};
	for (const type of ["keydown", "pointerdown"]) addEventListener(type, () => Date.now() - active >= 1e3 && said(), {
		capture: true,
		passive: true
	});
	addEventListener("focus", said, { capture: true });
	addEventListener("keydown", (e) => {
		if (e.key === "Escape" && !e.isComposing) setTimeout(() => e.defaultPrevented || send({ nt: "escape" }));
	});
	addEventListener("error", (e) => thrown(e) != null && send({
		nt: "error",
		message: String(e.message)
	}));
	addEventListener("unhandledrejection", (e) => send({
		nt: "error",
		message: why(e.reason)
	}));
	addEventListener("load", () => {
		const root = document.documentElement;
		new ResizeObserver(([e]) => send({
			nt: "height",
			px: e.contentRect.height ? Math.ceil(root.getBoundingClientRect().height) : 0
		})).observe(root);
		send({ nt: "ready" });
	});
})();
`,qr=`(function() {
	// src/ui/ends.ts
	/** Marks \`el\` with \`data-before\` and \`data-after\` while there is more of what it scrolls past that end, down or \`across\`: it fades out there
	* (styles/controls.css), there being no scroll bars to say so. An element's ref, or called with it: what it gives back ends it. */
	function ends(el, across = false) {
		if (!el) return;
		const say = () => {
			const [at, room, all] = across ? [
				el.scrollLeft,
				el.clientWidth,
				el.scrollWidth
			] : [
				el.scrollTop,
				el.clientHeight,
				el.scrollHeight
			];
			el.toggleAttribute("data-before", at > 1);
			el.toggleAttribute("data-after", at < all - room - 1);
		};
		const sized = new ResizeObserver(say);
		sized.observe(el);
		const changed = new MutationObserver(say);
		changed.observe(el, {
			childList: true,
			subtree: true
		});
		el.addEventListener("scroll", say, { passive: true });
		return () => {
			sized.disconnect();
			changed.disconnect();
			el.removeEventListener("scroll", say);
		};
	}
	// src/ui/md-lists.ts
	/** A line's indent, its list marker with what follows it ("" in a line of no list), and the rest. As
	* GFM reads them: a checkbox after any marker, the space after either left out at the end of the line. */
	const ITEM = /^([ \\t]*)((?:[-*+]|\\d{1,9}[.)])(?:[ \\t]+(?:\\[[ xX]\\](?:[ \\t]+|$))?|$)|)(.*)$/s;
	/** A numbered item's number and the mark after it, at the start of its marker. */
	const NUMBER = /^(\\d{1,9})([.)])/;
	const kindOf = (marker) => !marker ? null : marker.includes("[") ? "check" : /\\d/.test(marker) ? "number" : "bullet";
	/** Where the line \`at\` is on starts, in a textarea's text, whose line breaks are all \`\\n\`. */
	const lineStart = (text, at) => at === 0 ? 0 : text.lastIndexOf("\\n", at - 1) + 1;
	const lineOf = (text, at) => text.slice(0, at).split("\\n").length - 1;
	/** The first and the last line \`from\`–\`to\` touch: whole lines selected end after the last one's line
	* break, not on the next line. */
	const touched = (text, from, to) => [lineOf(text, from), lineOf(text, to > from && text[to - 1] === "\\n" ? to - 1 : to)];
	/** Whether each of \`lines\` is in a fenced code block: one opened above and not closed by a fence of the
	* same kind, at least as long, with only spaces after it. As CommonMark has them: no backtick after a
	* backtick fence, which is code in a line. */
	function inCode(lines) {
		let open = "";
		return lines.map((line) => {
			const was = open !== "";
			const fence = /^ {0,3}(\`{3,}(?=[^\`]*$)|~{3,})(.*)$/.exec(line);
			if (fence && !open) open = fence[1];
			else if (fence && fence[1][0] === open[0] && fence[1].length >= open.length && /^[ \\t]*$/.test(fence[2])) open = "";
			return was;
		});
	}
	/** How many columns \`space\` takes from column \`from\`, a tab up to the next of every 4, as CommonMark
	* counts them. */
	function columns(space, from = 0) {
		let n = from;
		for (const c of space) n = c === "	" ? n + 4 - n % 4 : n + 1;
		return n - from;
	}
	function read(line, code) {
		const [, lead, marker] = ITEM.exec(line);
		const indent = columns(lead);
		if (code || !marker) return {
			indent,
			words: null
		};
		const [, bullet, gap] = /^([-*+]|\\d{1,9}[.)])([ \\t]*)/.exec(marker);
		const space = columns(gap, indent + bullet.length);
		return {
			indent,
			words: indent + bullet.length + (space === 0 || space > 4 ? 1 : space)
		};
	}
	/** A line starting a block that the paragraph before it doesn't go on into: a quote, heading, fence or
	* rule. */
	const BLOCK = /^ {0,3}(>|#{1,6}(?:[ \\t]|$)|\`{3,}|~{3,}|([-*_])(?:[ \\t]*\\2){2,}[ \\t]*$)/;
	/** Whether \`s\`, a line or an item's words, leaves a paragraph that the next line can go on with: text,
	* or a quote of it; not a heading, fence or rule. */
	function paragraph(s) {
		const block = BLOCK.exec(s);
		return !!s.trim() && (!block || block[1] === ">");
	}
	/** Which list an item's marker puts it in, of the items in a row at a level: its bullet, or the mark
	* after its number. */
	function listOf(line) {
		const marker = ITEM.exec(line)[2];
		return NUMBER.exec(marker)?.[2] ?? marker[0];
	}
	function readLines(text) {
		const lines = text.split("\\n");
		const code = inCode(lines);
		const d = {
			lines,
			code,
			at: lines.map((l, i) => read(l, code[i])),
			owner: []
		};
		relate(d);
		return d;
	}
	/** Finds the item each line is in, for an item the one it is under: the last one open whose words it
	* starts at or past. A line going on with the paragraph before it, however far out, stays in that. */
	function relate(d) {
		const open = [];
		let afterParagraph = false;
		d.owner = d.lines.map((line, i) => {
			const { indent, words } = d.at[i];
			const lazy = afterParagraph && words === null && !!line.trim() && !d.code[i] && !BLOCK.test(line);
			if (line.trim() && !lazy) while (open.length && indent < open[open.length - 1].words) open.pop();
			const owner = open.length ? open[open.length - 1].i : -1;
			if (words !== null) open.push({
				i,
				words
			});
			const [, , marker, rest] = ITEM.exec(line);
			afterParagraph = !d.code[i] && (words === null ? paragraph(line) : marker.includes("[") || paragraph(rest));
			return owner;
		});
	}
	function put(d, i, line) {
		d.lines[i] = line;
		d.at[i] = read(line, d.code[i]);
	}
	/** The item before the item at \`i\` in its list, past what is in that one; null where the list starts
	* with it. */
	function sibling({ lines, at, owner }, i) {
		for (let j = i - 1; j >= 0; j--) {
			if (!lines[j].trim() || owner[j] !== owner[i] && j !== owner[i]) continue;
			return owner[j] === owner[i] && at[j].words !== null ? j : null;
		}
		return null;
	}
	/** Whether line \`j\` is in the item at \`i\`, however far down. */
	function inside({ owner }, j, i) {
		for (let k = owner[j]; k !== -1; k = owner[k]) if (k === i) return true;
		return false;
	}
	/** The lines in the item at \`i\` after it, blank ones among them. */
	function under(d, i) {
		const out = [];
		for (let j = i + 1; j < d.lines.length && (!d.lines[j].trim() || inside(d, j, i)); j++) out.push(j);
		return out;
	}
	/** Moves line \`i\` in \`by\` columns, or out, no further than the margin. */
	function shift(d, i, by) {
		const line = d.lines[i];
		if (line.trim()) put(d, i, " ".repeat(Math.max(0, d.at[i].indent + by)) + line.replace(/^[ \\t]*/, ""));
	}
	/** Gives line \`i\` the list marker \`marker\`, "" for none. What is in an item moves as far as its words do,
	* to stay in it, or to where they start once it is an item no more. */
	function mark(d, i, marker) {
		const [, lead, , rest] = ITEM.exec(d.lines[i]);
		const { words } = d.at[i];
		put(d, i, lead + marker + rest);
		const now = d.at[i].words ?? d.at[i].indent;
		if (words !== null && now !== words) for (const j of under(d, i)) shift(d, j, now - words);
	}
	/** The item after the one at \`i\` and what is in it, where that is the next in the same list. */
	function following(d, i) {
		const j = i + under(d, i).length + 1;
		return j < d.lines.length && d.at[j].words !== null && d.owner[j] === d.owner[i] && listOf(d.lines[j]) === listOf(d.lines[i]) ? [j] : [];
	}
	/** Numbers the numbered items at \`starts\`, and those after them in their lists, on from the item before
	* each at its level, or from 1; other lists keep their numbers. */
	function renumber(d, starts) {
		const done = /* @__PURE__ */ new Set();
		for (let i = Math.min(...starts); i < d.lines.length; i++) {
			const marker = ITEM.exec(d.lines[i])[2];
			const number = d.at[i].words !== null && NUMBER.exec(marker);
			if (!number) continue;
			const before = sibling(d, i);
			const goesOn = before !== null && done.has(before) && listOf(d.lines[before]) === listOf(d.lines[i]);
			if (!starts.includes(i) && !goesOn) continue;
			const previous = before === null ? null : NUMBER.exec(ITEM.exec(d.lines[before])[2]);
			mark(d, i, (previous?.[2] === number[2] ? Number(previous[1]) + 1 : 1) + marker.slice(number[1].length));
			done.add(i);
		}
	}
	/** The edit making \`text\` the lines of \`d\`, the same before line \`first\`, then selecting \`select\`. */
	function rewrite(text, d, first, select) {
		const lines = text.split("\\n");
		let end = lines.length - 1;
		while (end > first && lines[end] === d.lines[end]) end--;
		const from = lines.slice(0, first).reduce((n, l) => n + l.length + 1, 0);
		return {
			from,
			to: from + lines.slice(first, end + 1).join("\\n").length,
			text: d.lines.slice(first, end + 1).join("\\n"),
			select
		};
	}
	/** Where \`offset\` in \`text\` is in the lines of \`d\`, each changed only at its start: as far into the rest. */
	function place(text, d, offset) {
		const start = lineStart(text, offset);
		const i = lineOf(text, offset);
		const [was, now] = [text.slice(start).split("\\n", 1)[0], d.lines[i]];
		let same = 0;
		while (same < Math.min(was.length, now.length) && was.at(-1 - same) === now.at(-1 - same)) same++;
		const into = offset - start;
		const [head, newHead] = [was.length - same, now.length - same];
		return d.lines.slice(0, i).reduce((n, l) => n + l.length + 1, 0) + (into < head ? Math.min(into, newHead) : into + newHead - head);
	}
	/** Moves the items \`from\`–\`to\` touch in or out a level, each with what is under it, all by as much as
	* the first of them moves: in, under the item before it at its level, where that one's words start; out,
	* to where the item it is under starts, or the margin. The numbered lists they join and leave number on
	* from the item before at its level, or from 1. Null where none is an item, or the first can't move: in,
	* with no item before it at its level; out, at the margin already. */
	function indentList(text, from, to, by) {
		const d = readLines(text);
		const [first, last] = touched(text, from, to);
		const items = [];
		for (let i = first; i <= last; i++) if (d.at[i].words !== null) items.push(i);
		if (!items.length) return null;
		const { indent } = d.at[items[0]];
		let target = null;
		if (by > 0) {
			const before = sibling(d, items[0]);
			if (before !== null) target = d.at[before].words;
		} else if (indent > 0) {
			const parent = d.owner[items[0]];
			target = parent === -1 ? 0 : d.at[parent].indent;
		}
		if (target === null) return null;
		const moved = /* @__PURE__ */ new Set();
		const starts = [];
		for (const i of items) {
			if (moved.has(i)) continue;
			for (const j of [i, ...under(d, i)]) moved.add(j);
			starts.push(i, ...following(d, i));
		}
		for (const j of moved) shift(d, j, target - indent);
		relate(d);
		renumber(d, starts);
		return rewrite(text, d, items[0], [place(text, d, from), place(text, d, to)]);
	}
	/** Makes the lines \`from\`–\`to\` touch items of a \`kind\` list, or plain lines where they are all that
	* already, what is under them still under them. Items of it stay as they are, ticked or not; a few lines
	* at once leave the blank ones be. Numbers go on as \`indentList\` has them. */
	function toggleList(text, from, to, kind) {
		const d = readLines(text);
		const [first, last] = touched(text, from, to);
		const items = [];
		for (let i = first; i <= last; i++) if (first === last || d.lines[i].trim()) items.push(i);
		const was = items.map((i) => ITEM.exec(d.lines[i])[2]);
		const off = was.every((m) => kindOf(m) === kind);
		const starts = [];
		items.forEach((i, k) => {
			const marker = off ? "" : kindOf(was[k]) === kind ? was[k] : kind === "number" ? "1. " : kind === "check" ? "- [ ] " : "- ";
			if (marker === was[k]) return;
			starts.push(i, ...following(d, i));
			mark(d, i, marker);
			relate(d);
		});
		renumber(d, starts);
		const start = lineStart(text, from);
		if (from !== to || last > first) return rewrite(text, d, first, [start, start + d.lines.slice(first, last + 1).join("\\n").length]);
		const [, lead, marker, rest] = ITEM.exec(text.slice(start).split("\\n", 1)[0]);
		const caret = start + d.lines[first].length - rest.length + Math.max(0, from - start - lead.length - marker.length);
		return rewrite(text, d, first, [caret, caret]);
	}
	/** What a line break at \`at\` does at the end of a list item: starts the next, or, where the item has
	* nothing in it, takes it out a level, or ends the list at the margin. Null elsewhere, where it is only a
	* line break, as in a fenced code block. */
	function continueList(text, at) {
		const start = lineStart(text, at);
		const end = text.indexOf("\\n", at) < 0 ? text.length : text.indexOf("\\n", at);
		const [, indent, marker, rest] = ITEM.exec(text.slice(start, at));
		if (!marker || text.slice(at, end).trim() || inCode(text.slice(0, end).split("\\n")).at(-1)) return null;
		if (!rest.trim()) return indent ? indentList(text, at, at, -1) : {
			from: start,
			to: at,
			text: "",
			select: [start, start]
		};
		const next = \`\\n\${indent}\${marker.replace(/\\[[xX]\\]/, "[ ]").replace(/\\d+/, (d) => String(Number(d) + 1))}\`;
		return {
			from: at,
			to: at,
			text: next,
			select: [at + next.length, at + next.length]
		};
	}
	const TICK = /^(\\s*(?:[-*+]|\\d+[.)])\\s+\\[)([ xX])(\\])/;
	/** \`text\` with the checklist item on \`line\` (1-based) ticked or unticked. */
	function toggleTick(text, line) {
		const lines = text.split("\\n");
		lines[line - 1] = lines[line - 1].replace(TICK, (_, open, mark, close) => \`\${open}\${mark === " " ? "x" : " "}\${close}\`);
		return lines.join("\\n");
	}
	// src/ui/md-edit.ts
	/** Makes \`box\` as tall as what is written in it, measured on \`copy\`, as wide: the box itself, cut short to
	* be measured, would cut short what scrolls around it, which would jump. */
	function fit(box, copy) {
		copy.value = box.value;
		box.style.height = \`\${copy.scrollHeight}px\`;
	}
	/** Scrolls what \`box\` is in, as little as it takes, to bring the line with the cursor in sight: \`copy\`,
	* measured up to the cursor, is put on that line for it. */
	function reveal(box, copy) {
		const { lineHeight, paddingBottom } = getComputedStyle(box);
		const line = parseFloat(lineHeight);
		copy.value = box.value.slice(0, box.selectionEnd);
		copy.style.top = \`\${box.offsetTop + copy.scrollHeight - parseFloat(paddingBottom) - line}px\`;
		copy.style.height = \`\${line}px\`;
		copy.scrollIntoView({ block: "nearest" });
		copy.style.height = "";
	}
	/** Makes \`e\` in \`area\` through the browser, heard as typing is (\`input\`, by React too). */
	function apply(area, e) {
		area.focus();
		area.setSelectionRange(e.from, e.to);
		if (e.text) document.execCommand("insertText", false, e.text);
		else if (e.from < e.to) document.execCommand("delete");
		area.setSelectionRange(...e.select);
	}
	const mac = /Mac|iPhone|iPad/.test(navigator.userAgent);
	/** The keys of each format, with ⌘, or Ctrl where it isn't a Mac. */
	const KEYS = {
		bold: "B",
		italic: "I",
		underline: "U",
		strike: "⇧X",
		mark: "⇧H"
	};
	const isFormat = (name) => Object.hasOwn(KEYS, name);
	/** Those as they are written, \`⇧⌘X\` or \`Ctrl + Shift + X\`; and undo's. */
	const keysOf = (what) => {
		const keys = what === "undo" ? "Z" : KEYS[what];
		return mac ? keys.replace(/.$/, "⌘$&") : \`Ctrl + \${keys.replace("⇧", "Shift + ")}\`;
	};
	/** The buttons below the box, \`row\`, scroll sideways where they don't all fit, by a wheel too, until the function given back is
	* called, fading out on the side with more. */
	function sideways(row) {
		const wheel = (e) => {
			const was = row.scrollLeft;
			if (!e.deltaX && !e.ctrlKey) row.scrollLeft += e.deltaY * (e.deltaMode ? 16 : 1);
			if (row.scrollLeft !== was) e.preventDefault();
		};
		const stop = ends(row, true);
		row.addEventListener("wheel", wheel, { passive: false });
		return () => {
			stop();
			row.removeEventListener("wheel", wheel);
		};
	}
	/** \`looks\` of \`was\`, each where its words are in \`now\`, what changed between the two being one stretch: it is of a look only within its
	* words, not at either end. */
	function moved(looks, was, now) {
		const most = Math.min(was.length, now.length);
		let from = 0;
		while (from < most && was[from] === now[from]) from++;
		let same = 0;
		while (same < most - from && was[was.length - 1 - same] === now[now.length - 1 - same]) same++;
		const [to, by] = [was.length - same, now.length - was.length];
		return looks.flatMap(([a, b, as]) => {
			const start = a >= to ? a + by : Math.min(a, to + by);
			const end = b <= from ? b : b >= to ? b + by : from;
			return start < end ? [[
				start,
				end,
				as
			]] : [];
		});
	}
	/** Puts \`text\` in \`layer\`, each of \`looks\` in an element of its class. */
	function dress(layer, text, looks) {
		const whole = document.createDocumentFragment();
		const open = [{
			to: text.length,
			in: whole
		}];
		let on = 0;
		const write = (to) => {
			if (on < to) open.at(-1).in.append(text.slice(on, to));
			on = Math.max(on, to);
		};
		const end = (at) => {
			for (let last = open.at(-1); open.length > 1 && last.to <= at; last = open.at(-1)) {
				write(last.to);
				open.pop();
			}
		};
		for (const [from, to, as] of looks) {
			end(from);
			write(from);
			const el = document.createElement("span");
			el.className = \`look-\${as}\`;
			open.at(-1).in.append(el);
			open.push({
				to: Math.min(to, open.at(-1).to),
				in: el
			});
		}
		end(text.length);
		write(text.length);
		layer.replaceChildren(whole);
	}
	/** A text up to this long is read again at each letter; a longer one, which may take a phone longer than a letter does, once typing rests. */
	const AT_ONCE = 2e3;
	const REST = 200;
	/** Shows what is written in \`box\` in \`under\`, a layer under it, as \`read\` says it looks, now or later; until then what was read before goes
	* along with what is typed. The box's own words are not seen, only its cursor and what is selected (\`.md-look\` in sheets.css). What an input
	* method composes goes in \`over\`, one over it: the box may colour what is behind that. Until \`stop\`. */
	function showing(box, under, over, read) {
		let text = "";
		let looks = [];
		let composed = "";
		let began = 0;
		let timer = 0;
		let stopped = false;
		const put = (now) => {
			looks = now;
			const at = composed ? [began, box.selectionEnd - composed.length].find((at) => at >= 0 && text.startsWith(composed, at)) : void 0;
			const composing = at === void 0 ? [] : [[
				at,
				at + composed.length,
				"composing"
			]];
			dress(under, text, [...looks, ...composing].sort((a, b) => a[0] - b[0] || b[1] - a[1]));
			dress(over, composing.length ? text : "", composing);
		};
		const look = () => {
			const [of, found] = [text, read(text)];
			if (Array.isArray(found)) return put(found);
			put(looks);
			found.then((found) => !stopped && text === of && put(found));
		};
		const begin = () => {
			began = box.selectionStart;
		};
		const composing = (e) => {
			composed = e.type === "compositionend" ? "" : e.data;
			put(looks);
		};
		box.addEventListener("compositionstart", begin);
		box.addEventListener("compositionupdate", composing);
		box.addEventListener("compositionend", composing);
		return {
			/** Once what is written has changed, by typing or from elsewhere. */
			draw() {
				if (box.value === text) return;
				looks = moved(looks, text, box.value);
				text = box.value;
				clearTimeout(timer);
				if (text.length <= AT_ONCE) return look();
				put(looks);
				timer = window.setTimeout(look, REST);
			},
			stop() {
				stopped = true;
				clearTimeout(timer);
				box.removeEventListener("compositionstart", begin);
				box.removeEventListener("compositionupdate", composing);
				box.removeEventListener("compositionend", composing);
			}
		};
	}
	/** Typing, which goes into one step of undo while it keeps on in one place without a pause. */
	const TYPING = /^(insertText|deleteContentBackward|deleteContentForward)$/;
	const PAUSE = 1e3;
	/** What the keys and the buttons below \`area\` do to what is written in it, until \`stop\`: Enter going on with a list,
	* Tab moving items, those of the formats, should \`toggle\` have them, and undo and redo of the box's own, by the button and the keys, as the
	* document's would take back what was typed in other boxes too, as a task's title. \`undoable\` hears whether there is anything to undo. */
	function editing(area, undoable, toggle) {
		const past = [];
		const future = [];
		const now = () => ({
			text: area.value,
			select: [area.selectionStart, area.selectionEnd]
		});
		let seen = now();
		let typed = -Infinity;
		let kind = "";
		let composed = null;
		let quiet = false;
		let stopped = false;
		const step = (s) => {
			past.push(s);
			future.length = 0;
			undoable(true);
		};
		const settle = () => {
			if (composed && area.value !== composed.text && past.at(-1)?.text !== composed.text) step(composed);
			composed = null;
		};
		const sync = () => {
			if (area.value === seen.text) return;
			step(seen);
			seen = now();
			typed = -Infinity;
		};
		const record = () => {
			sync();
			if (past.at(-1)?.text !== area.value) step(now());
		};
		const edit = (e) => {
			settle();
			sync();
			if (area.value.slice(e.from, e.to) === e.text) {
				area.focus();
				return area.setSelectionRange(...e.select);
			}
			record();
			quiet = true;
			apply(area, e);
			quiet = false;
			seen = now();
			typed = -Infinity;
		};
		const restore = (from, to) => {
			settle();
			sync();
			const s = from.pop();
			if (!s) return;
			to.push(now());
			quiet = true;
			apply(area, {
				from: 0,
				to: area.value.length,
				text: s.text,
				select: s.select
			});
			quiet = false;
			seen = now();
			typed = -Infinity;
			undoable(past.length > 0);
		};
		const indent = (by) => {
			const next = indentList(area.value, area.selectionStart, area.selectionEnd, by);
			if (next) edit(next);
			return !!next;
		};
		let turn = Promise.resolve();
		let on = { at: seen };
		const same = (a, b) => a.text === b.text && String(a.select) === String(b.select);
		const format = (f) => {
			if (!same(now(), on.at)) on = { at: now() };
			const mine = on;
			const still = () => !stopped && mine === on && same(now(), mine.at);
			const press = async () => {
				const { text, select } = mine.at;
				const next = still() ? await toggle(text, ...select, f) : null;
				if (!next || !still()) return;
				edit(next);
				mine.at = now();
			};
			return turn = turn.then(press, press);
		};
		const before = (e) => {
			if (quiet) return;
			if ((e.inputType === "insertLineBreak" || e.inputType === "insertParagraph") && area.selectionStart === area.selectionEnd) {
				const next = continueList(area.value, area.selectionStart);
				if (next) {
					e.preventDefault();
					return edit(next);
				}
			}
			if (e.isComposing || e.inputType === "insertCompositionText") return;
			const typing = TYPING.test(e.inputType);
			const was = kind;
			kind = e.inputType.slice(0, 6);
			const moved = area.selectionStart !== seen.select[0] || area.selectionEnd !== seen.select[1];
			if (!typing || moved || e.timeStamp - typed > PAUSE || kind !== was) record();
			else sync();
			typed = typing ? e.timeStamp : -Infinity;
		};
		const composing = () => {
			sync();
			composed = now();
		};
		const composedDone = () => {
			settle();
			typed = -Infinity;
		};
		const changed = () => {
			seen = now();
		};
		const keys = (e) => {
			if (e.key === "Tab" && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing) {
				if (indent(e.shiftKey ? -1 : 1)) e.preventDefault();
				return;
			}
			const key = e.key.toLowerCase();
			const pressed = (e.shiftKey ? "⇧" : "") + key.toUpperCase();
			const f = toggle && !e.altKey && !e.isComposing && e.metaKey === mac && e.ctrlKey !== mac && Object.keys(KEYS).find((f) => KEYS[f] === pressed);
			if (f) {
				e.preventDefault();
				format(f);
				return;
			}
			const undo = (e.metaKey || e.ctrlKey) && !e.altKey && key === "z";
			if (!undo && !(e.ctrlKey && !e.metaKey && key === "y")) return;
			e.preventDefault();
			if (undo && !e.shiftKey) restore(past, future);
			else restore(future, past);
		};
		const history = (e) => {
			if (e.inputType !== "historyUndo" && e.inputType !== "historyRedo" || !area.matches(":focus")) return;
			e.preventDefault();
			if (e.inputType === "historyUndo") restore(past, future);
			else restore(future, past);
		};
		area.addEventListener("beforeinput", before);
		area.addEventListener("compositionstart", composing);
		area.addEventListener("compositionend", composedDone);
		area.addEventListener("input", changed);
		area.addEventListener("keydown", keys);
		document.addEventListener("beforeinput", history, true);
		return {
			/** After whatever changed the text from elsewhere. */
			sync,
			list: (kind) => edit(toggleList(area.value, area.selectionStart, area.selectionEnd, kind)),
			indent,
			format,
			/** \`text\` in place of what is selected, the cursor after it. */
			insert: (text) => {
				const from = area.selectionStart;
				edit({
					from,
					to: area.selectionEnd,
					text,
					select: [from + text.length, from + text.length]
				});
			},
			/** \`text\` in place of all that is written, the cursor after it. */
			replace: (text) => edit({
				from: 0,
				to: area.value.length,
				text,
				select: [text.length, text.length]
			}),
			undo: () => restore(past, future),
			stop() {
				stopped = true;
				area.removeEventListener("beforeinput", before);
				area.removeEventListener("compositionstart", composing);
				area.removeEventListener("compositionend", composedDone);
				area.removeEventListener("input", changed);
				area.removeEventListener("keydown", keys);
				document.removeEventListener("beforeinput", history, true);
			}
		};
	}
	// src/ui/motion.ts
	/** Whether the system asks for less motion: what would glide or slide is there at once. */
	const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
	// src/ui/sideways.ts
	/** Whether a finger going sideways on \`e\` is for it: a field, the graph, a control dragged that way, or what scrolls. */
	function goesAlong(e) {
		if (e.matches("input, textarea, .graph-wrap, .seg")) return true;
		const { touchAction, overflowX } = getComputedStyle(e);
		return touchAction === "none" || e.scrollWidth > e.clientWidth && /auto|scroll/.test(overflowX);
	}
	/** On an event of a finger something has taken for itself. By the event, which a plugin's frame has one of for its two scripts, and for what is in
	* a closed shadow root, where no one else can see what it is on. */
	const TAKEN = Symbol.for("nexttodo.taken");
	const take = (e) => void (e[TAKEN] = true);
	/** Whether this is WebKit on an iPhone or iPad. */
	const apple = () => CSS.supports("-webkit-touch-callout", "none");
	/** Whether a finger now \`dx\` and \`dy\` from where it touched goes sideways, not up or down; \`null\` while it can't be said yet, too near for it.
	* Chromium tells of its moves from 8 px on, and is to be told at the first of them whether it is taken (\`takeMoves\`). */
	function goesSideways(dx, dy) {
		const [x, y] = [Math.abs(dx), Math.abs(dy)];
		return x === y || Math.hypot(x, y) < (apple() ? 10 : 8) ? null : x > y;
	}
	/** Takes a finger's moves on \`el\` from the browser while they are \`ours\`, from the first it tells of. Chromium on a phone goes by them too,
	* though \`touch-action\` leaves it nothing to scroll that way: let go of at some speed, it flicks on unseen, and for half a second or more a
	* tap only stops that, no click coming of it. It then waits for this from the touch's start on, before it scrolls too: so only on what there is
	* something to swipe on, and not in WebKit, which does no such thing. Gives how to stop. */
	function takeMoves(el, ours) {
		if (apple()) return () => {};
		const move = (e) => ours() && e.preventDefault();
		el.addEventListener("touchmove", move, { passive: false });
		return () => el.removeEventListener("touchmove", move);
	}
	// src/domain/card-face.ts
	/** What \`card\` says at \`now\`, in milliseconds since 1970: the last of what it says \`later\` whose time has come, or as it is; and when it
	* says something else next, if it does. */
	function faceAt(card, now) {
		const later = card.later ?? [];
		const come = later.filter((l) => l.at <= now).length;
		return {
			face: come ? later[come - 1] : card,
			until: later[come]?.at
		};
	}
	// src/plugins/sheet.ts
	const shares = () => "adoptedStyleSheets" in document;
	var Sheet = class {
		/** What roots adopt, where they can. */
		shared = shares() ? new CSSStyleSheet() : null;
		/** Where they can't, the elements with its rules. */
		#elements = /* @__PURE__ */ new Set();
		#css = "";
		constructor(css) {
			this.set(css);
		}
		/** Has it be of the rules \`css\` from now on, wherever it is. */
		set(css) {
			if (this.shared) return this.shared.replaceSync(css);
			this.#css = css;
			for (const ref of this.#elements) {
				const element = ref.deref();
				if (element) element.textContent = css;
				else this.#elements.delete(ref);
			}
		}
		element() {
			const element = Object.assign(document.createElement("style"), { textContent: this.#css });
			this.#elements.add(new WeakRef(element));
			return element;
		}
	};
	/** Has \`root\` styled by \`sheet\`, over the style elements it is filled with, now and later. */
	function adopt(root, sheet) {
		if (sheet.shared) {
			root.adoptedStyleSheets = [sheet.shared];
			return;
		}
		const element = sheet.element();
		const put = () => element.parentNode !== root && root.append(element);
		put();
		new MutationObserver(put).observe(root, { childList: true });
	}
	/** Fills \`root\` with \`content\`, a plugin's, styled by \`sheets\`. */
	function fill(root, sheets, content) {
		if (shares()) {
			root.adoptedStyleSheets = sheets.map((s) => s.shared);
			root.replaceChildren(content);
			return;
		}
		const apart = document.createElement("nt-content");
		Object.assign(apart.style, {
			display: "contents",
			fontSize: "inherit"
		});
		apart.append(content);
		root.replaceChildren(apart, ...sheets.map((s) => s.element()));
	}
	// src/plugins/components.ts
	var _staticBlock;
	const parts = new Sheet(JSON.parse(document.querySelector("script[data-nt]").dataset.nt).look.parts);
	addEventListener("message", (e) => {
		if (e.source !== parent) return;
		const m = e.data;
		if (m.nt === "look") parts.set(m.look.parts);
	});
	/** \`host\`'s closed shadow root, with the parts' rules. A finger on what goes sideways in it is its own. */
	function shadow(host, init) {
		const root = host.attachShadow({
			mode: "closed",
			...init
		});
		adopt(root, parts);
		root.addEventListener("pointerdown", (e) => {
			const on = e.composedPath();
			if (on.slice(0, on.indexOf(root)).some((e) => e instanceof Element && goesAlong(e))) take(e);
		});
		return root;
	}
	/** The icons \`nt-icon\` draws, by name: Lucide's (ISC licence, https://lucide.dev), as of lucide-react
	* 1.66, kept as they are so that plugins' icons don't change as NextTodo's do. */
	const ICONS = {
		"check": "<path d=\\"M20 6 9 17l-5-5\\"/>",
		"x": "<path d=\\"M18 6 6 18\\"/><path d=\\"m6 6 12 12\\"/>",
		"plus": "<path d=\\"M5 12h14\\"/><path d=\\"M12 5v14\\"/>",
		"minus": "<path d=\\"M5 12h14\\"/>",
		"chevron-right": "<path d=\\"m9 18 6-6-6-6\\"/>",
		"chevron-left": "<path d=\\"m15 18-6-6 6-6\\"/>",
		"chevron-down": "<path d=\\"m6 9 6 6 6-6\\"/>",
		"chevron-up": "<path d=\\"m18 15-6-6-6 6\\"/>",
		"chevrons-up-down": "<path d=\\"m7 15 5 5 5-5\\"/><path d=\\"m7 9 5-5 5 5\\"/>",
		"calendar-arrow-right": "<path d=\\"M16 2v3\\"/><path d=\\"m18 21 3-3h-6\\"/><path d=\\"M21 12.34V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2h7.35\\"/><path d=\\"m21 18-3-3\\"/><path d=\\"M3 9h18\\"/><path d=\\"M8 2v3\\"/>",
		"calendar": "<path d=\\"M8 2v3\\"/><path d=\\"M16 2v3\\"/><rect x=\\"3\\" y=\\"3\\" width=\\"18\\" height=\\"18\\" rx=\\"2\\"/><path d=\\"M3 9h18\\"/>",
		"clock": "<circle cx=\\"12\\" cy=\\"12\\" r=\\"10\\"/><path d=\\"M12 6v6l4 2\\"/>",
		"timer": "<line x1=\\"10\\" x2=\\"14\\" y1=\\"2\\" y2=\\"2\\"/><line x1=\\"12\\" x2=\\"15\\" y1=\\"14\\" y2=\\"11\\"/><circle cx=\\"12\\" cy=\\"14\\" r=\\"8\\"/>",
		"play": "<path d=\\"M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z\\"/>",
		"pause": "<rect x=\\"14\\" y=\\"3\\" width=\\"5\\" height=\\"18\\" rx=\\"1\\"/><rect x=\\"5\\" y=\\"3\\" width=\\"5\\" height=\\"18\\" rx=\\"1\\"/>",
		"square": "<rect width=\\"18\\" height=\\"18\\" x=\\"3\\" y=\\"3\\" rx=\\"2\\"/>",
		"rotate-ccw": "<path d=\\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\\"/><path d=\\"M3 3v5h5\\"/>",
		"refresh-cw": "<path d=\\"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8\\"/><path d=\\"M21 3v5h-5\\"/><path d=\\"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16\\"/><path d=\\"M8 16H3v5\\"/>",
		"settings": "<path d=\\"M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915\\"/><circle cx=\\"12\\" cy=\\"12\\" r=\\"3\\"/>",
		"trash-2": "<path d=\\"M10 11v6\\"/><path d=\\"M14 11v6\\"/><path d=\\"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6\\"/><path d=\\"M3 6h18\\"/><path d=\\"M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2\\"/>",
		"pencil": "<path d=\\"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z\\"/><path d=\\"m15 5 4 4\\"/>",
		"star": "<path d=\\"M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z\\"/>",
		"star-off": "<path d=\\"m10.344 4.688 1.181-2.393a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.237 3.152\\"/><path d=\\"m17.945 17.945.43 2.505a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a8 8 0 0 0 .4-.099\\"/><path d=\\"m2 2 20 20\\"/>",
		"heart": "<path d=\\"M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5\\"/>",
		"flag": "<path d=\\"M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528\\"/>",
		"bell": "<path d=\\"M10.268 21a2 2 0 0 0 3.464 0\\"/><path d=\\"M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326\\"/>",
		"list": "<path d=\\"M3 5h.01\\"/><path d=\\"M3 12h.01\\"/><path d=\\"M3 19h.01\\"/><path d=\\"M8 5h13\\"/><path d=\\"M8 12h13\\"/><path d=\\"M8 19h13\\"/>",
		"list-ordered": "<path d=\\"M11 5h10\\"/><path d=\\"M11 12h10\\"/><path d=\\"M11 19h10\\"/><path d=\\"M4 4h1v5\\"/><path d=\\"M4 9h2\\"/><path d=\\"M6.5 20H3.4c0-1 2.6-1.925 2.6-3.5a1.5 1.5 0 0 0-2.6-1.02\\"/>",
		"list-indent-decrease": "<path d=\\"M21 5H11\\"/><path d=\\"M21 12H11\\"/><path d=\\"M21 19H11\\"/><path d=\\"m7 8-4 4 4 4\\"/>",
		"list-indent-increase": "<path d=\\"M21 5H11\\"/><path d=\\"M21 12H11\\"/><path d=\\"M21 19H11\\"/><path d=\\"m3 8 4 4-4 4\\"/>",
		"square-check": "<rect width=\\"18\\" height=\\"18\\" x=\\"3\\" y=\\"3\\" rx=\\"2\\"/><path d=\\"m16 9-5.5 5.5L8 12\\"/>",
		"undo-2": "<path d=\\"M9 14 4 9l5-5\\"/><path d=\\"M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11\\"/>",
		"bold": "<path d=\\"M6 12h9a4 4 0 010 8H7a1 1 0 01-1-1V5a1 1 0 011-1h7a4 4 0 010 8\\"/>",
		"italic": "<line x1=\\"19\\" x2=\\"10\\" y1=\\"4\\" y2=\\"4\\"/><line x1=\\"14\\" x2=\\"5\\" y1=\\"20\\" y2=\\"20\\"/><line x1=\\"15\\" x2=\\"9\\" y1=\\"4\\" y2=\\"20\\"/>",
		"underline": "<path d=\\"M6 4v6a6 6 0 0 0 12 0V4\\"/><line x1=\\"4\\" x2=\\"20\\" y1=\\"20\\" y2=\\"20\\"/>",
		"strikethrough": "<path d=\\"M16 4H9a3 3 0 0 0-2.83 4\\"/><path d=\\"M14 12a4 4 0 0 1 0 8H6\\"/><line x1=\\"4\\" x2=\\"20\\" y1=\\"12\\" y2=\\"12\\"/>",
		"highlighter": "<path d=\\"m9 11-6 6v3h9l3-3\\"/><path d=\\"m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4\\"/>",
		"layout-grid": "<rect width=\\"7\\" height=\\"7\\" x=\\"3\\" y=\\"3\\" rx=\\"1\\"/><rect width=\\"7\\" height=\\"7\\" x=\\"14\\" y=\\"3\\" rx=\\"1\\"/><rect width=\\"7\\" height=\\"7\\" x=\\"14\\" y=\\"14\\" rx=\\"1\\"/><rect width=\\"7\\" height=\\"7\\" x=\\"3\\" y=\\"14\\" rx=\\"1\\"/>",
		"chart-column": "<path d=\\"M3 3v16a2 2 0 0 0 2 2h16\\"/><path d=\\"M18 17V9\\"/><path d=\\"M13 17V5\\"/><path d=\\"M8 17v-3\\"/>",
		"target": "<circle cx=\\"12\\" cy=\\"12\\" r=\\"10\\"/><circle cx=\\"12\\" cy=\\"12\\" r=\\"6\\"/><circle cx=\\"12\\" cy=\\"12\\" r=\\"2\\"/>",
		"flame": "<path d=\\"M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4\\"/>",
		"trophy": "<path d=\\"M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2\\"/><path d=\\"M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2\\"/><path d=\\"M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3\\"/><path d=\\"M4 22h16\\"/><path d=\\"M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z\\"/><path d=\\"M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3\\"/>",
		"coffee": "<path d=\\"M10 2v2\\"/><path d=\\"M14 2v2\\"/><path d=\\"M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1\\"/><path d=\\"M6 2v2\\"/>",
		"book-open": "<path d=\\"M12 5v16\\"/><path d=\\"M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z\\"/>",
		"folder-input": "<path d=\\"M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-1\\"/><path d=\\"M2 13h10\\"/><path d=\\"m9 16 3-3-3-3\\"/>",
		"folder": "<path d=\\"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z\\"/>",
		"tag": "<path d=\\"M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z\\"/><circle cx=\\"7.5\\" cy=\\"7.5\\" r=\\".5\\" fill=\\"currentColor\\"/>",
		"search": "<path d=\\"m21 21-4.34-4.34\\"/><circle cx=\\"11\\" cy=\\"11\\" r=\\"8\\"/>",
		"ellipsis": "<circle cx=\\"12\\" cy=\\"12\\" r=\\"1\\"/><circle cx=\\"19\\" cy=\\"12\\" r=\\"1\\"/><circle cx=\\"5\\" cy=\\"12\\" r=\\"1\\"/>",
		"info": "<circle cx=\\"12\\" cy=\\"12\\" r=\\"10\\"/><path d=\\"M12 16v-4\\"/><path d=\\"M12 8h.01\\"/>",
		"triangle-alert": "<path d=\\"m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3\\"/><path d=\\"M12 9v4\\"/><path d=\\"M12 17h.01\\"/>",
		"circle-check": "<circle cx=\\"12\\" cy=\\"12\\" r=\\"10\\"/><path d=\\"m16 9-5.5 5.5L8 12\\"/>",
		"circle": "<circle cx=\\"12\\" cy=\\"12\\" r=\\"10\\"/>",
		"sun": "<circle cx=\\"12\\" cy=\\"12\\" r=\\"4\\"/><path d=\\"M12 2v2\\"/><path d=\\"M12 20v2\\"/><path d=\\"m4.93 4.93 1.41 1.41\\"/><path d=\\"m17.66 17.66 1.41 1.41\\"/><path d=\\"M2 12h2\\"/><path d=\\"M20 12h2\\"/><path d=\\"m6.34 17.66-1.41 1.41\\"/><path d=\\"m19.07 4.93-1.41 1.41\\"/>",
		"moon": "<path d=\\"M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401\\"/>",
		"zap": "<path d=\\"M15.914 4a1.5 1.5 0 00-2.474-1.561l-9 9A1.5 1.5 0 005.5 14h4.002a.5.5 0 01.471.666L8.086 20a1.5 1.5 0 002.475 1.56l9-9A1.5 1.5 0 0018.5 10h-3.997a.5.5 0 01-.472-.667z\\"/>",
		"link": "<path d=\\"M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71\\"/><path d=\\"M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71\\"/>",
		"external-link": "<path d=\\"M15 3h6v6\\"/><path d=\\"M10 14 21 3\\"/><path d=\\"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\\"/>",
		"copy": "<rect width=\\"14\\" height=\\"14\\" x=\\"8\\" y=\\"8\\" rx=\\"2\\" ry=\\"2\\"/><path d=\\"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2\\"/>",
		"download": "<path d=\\"M12 15V3\\"/><path d=\\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\\"/><path d=\\"m7 10 5 5 5-5\\"/>",
		"upload": "<path d=\\"M12 3v12\\"/><path d=\\"m17 8-5-5-5 5\\"/><path d=\\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\\"/>",
		"funnel": "<path d=\\"M10 20a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14z\\"/>",
		"sparkles": "<path d=\\"M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z\\"/><path d=\\"M20 2v4\\"/><path d=\\"M22 4h-4\\"/><circle cx=\\"4\\" cy=\\"20\\" r=\\"2\\"/>",
		"award": "<path d=\\"m15.477 12.89 1.515 8.526a.5.5 0 0 1-.81.47l-3.58-2.687a1 1 0 0 0-1.197 0l-3.586 2.686a.5.5 0 0 1-.81-.469l1.514-8.526\\"/><circle cx=\\"12\\" cy=\\"8\\" r=\\"6\\"/>",
		"briefcase": "<path d=\\"M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16\\"/><rect width=\\"20\\" height=\\"14\\" x=\\"2\\" y=\\"6\\" rx=\\"2\\"/>",
		"graduation-cap": "<path d=\\"M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z\\"/><path d=\\"M22 10v6\\"/><path d=\\"M6 12.5V16a6 3 0 0 0 12 0v-3.5\\"/>",
		"pen-line": "<path d=\\"M13 21h8\\"/><path d=\\"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z\\"/>",
		"file-text": "<path d=\\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\\"/><path d=\\"M14 2v5a1 1 0 0 0 1 1h5\\"/><path d=\\"M10 9H8\\"/><path d=\\"M16 13H8\\"/><path d=\\"M16 17H8\\"/>",
		"laptop": "<path d=\\"M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z\\"/><path d=\\"M20.054 15.987H3.946\\"/>",
		"code": "<path d=\\"m16 18 6-6-6-6\\"/><path d=\\"m8 6-6 6 6 6\\"/>",
		"flask-conical": "<path d=\\"M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2\\"/><path d=\\"M6.453 15h11.094\\"/><path d=\\"M8.5 2h7\\"/>",
		"calculator": "<rect width=\\"16\\" height=\\"20\\" x=\\"4\\" y=\\"2\\" rx=\\"2\\"/><line x1=\\"8\\" x2=\\"16\\" y1=\\"6\\" y2=\\"6\\"/><line x1=\\"16\\" x2=\\"16\\" y1=\\"14\\" y2=\\"18\\"/><path d=\\"M16 10h.01\\"/><path d=\\"M12 10h.01\\"/><path d=\\"M8 10h.01\\"/><path d=\\"M12 14h.01\\"/><path d=\\"M8 14h.01\\"/><path d=\\"M12 18h.01\\"/><path d=\\"M8 18h.01\\"/>",
		"lightbulb": "<path d=\\"M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5\\"/><path d=\\"M9 18h6\\"/><path d=\\"M10 22h4\\"/>",
		"house": "<path d=\\"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8\\"/><path d=\\"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\\"/>",
		"shopping-cart": "<path d=\\"m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18\\"/><path d=\\"M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25\\"/><circle cx=\\"18\\" cy=\\"20\\" r=\\"2\\"/><circle cx=\\"8\\" cy=\\"20\\" r=\\"2\\"/>",
		"utensils": "<path d=\\"M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2\\"/><path d=\\"M7 2v20\\"/><path d=\\"M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7\\"/>",
		"shirt": "<path d=\\"M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z\\"/>",
		"baby": "<path d=\\"M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5\\"/><path d=\\"M15 12h.01\\"/><path d=\\"M19.38 6.813A9 9 0 0 1 20.8 10.2a2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1\\"/><path d=\\"M9 12h.01\\"/>",
		"paw-print": "<circle cx=\\"11\\" cy=\\"4\\" r=\\"2\\"/><circle cx=\\"18\\" cy=\\"8\\" r=\\"2\\"/><circle cx=\\"20\\" cy=\\"16\\" r=\\"2\\"/><path d=\\"M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z\\"/>",
		"gift": "<path d=\\"M12 7v14\\"/><path d=\\"M20 11v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8\\"/><path d=\\"M7.5 7a1 1 0 0 1 0-5A4.8 8 0 0 1 12 7a4.8 8 0 0 1 4.5-5 1 1 0 0 1 0 5\\"/><rect x=\\"3\\" y=\\"7\\" width=\\"18\\" height=\\"4\\" rx=\\"1\\"/>",
		"dumbbell": "<path d=\\"M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z\\"/><path d=\\"m2.5 21.5 1.4-1.4\\"/><path d=\\"m20.1 3.9 1.4-1.4\\"/><path d=\\"M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z\\"/><path d=\\"m9.6 14.4 4.8-4.8\\"/>",
		"bike": "<circle cx=\\"18.5\\" cy=\\"17.5\\" r=\\"3.5\\"/><circle cx=\\"5.5\\" cy=\\"17.5\\" r=\\"3.5\\"/><circle cx=\\"15\\" cy=\\"5\\" r=\\"1\\"/><path d=\\"M12 17.5V14l-3-3 4-3 2 3h2\\"/>",
		"heart-pulse": "<path d=\\"M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5\\"/><path d=\\"M3.22 13H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27\\"/>",
		"pill": "<path d=\\"m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z\\"/><path d=\\"m8.5 8.5 7 7\\"/>",
		"wallet": "<path d=\\"M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1\\"/><path d=\\"M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4\\"/>",
		"piggy-bank": "<path d=\\"M11 17h3v2a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1v-3a3.16 3.16 0 0 0 2-2h1a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1h-1a5 5 0 0 0-2-4V3a4 4 0 0 0-3.2 1.6l-.3.4H11a6 6 0 0 0-6 6v1a5 5 0 0 0 2 4v3a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1z\\"/><path d=\\"M16 10h.01\\"/><path d=\\"M2 8v1a2 2 0 0 0 2 2h1\\"/>",
		"plane": "<path d=\\"M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z\\"/>",
		"car": "<path d=\\"M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2\\"/><circle cx=\\"7\\" cy=\\"17\\" r=\\"2\\"/><path d=\\"M9 17h6\\"/><circle cx=\\"17\\" cy=\\"17\\" r=\\"2\\"/>",
		"map-pin": "<path d=\\"M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0\\"/><circle cx=\\"12\\" cy=\\"10\\" r=\\"3\\"/>",
		"eighth-notes": "<path d=\\"M21 16V3a1 1 0 0 0-1.28-.96l-10 2.917a1 1 0 0 0-.72.96V19\\"/><circle cx=\\"18\\" cy=\\"16\\" r=\\"3\\"/><circle cx=\\"6\\" cy=\\"19\\" r=\\"3\\"/>",
		"camera": "<path d=\\"M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z\\"/><circle cx=\\"12\\" cy=\\"13\\" r=\\"3\\"/>",
		"palette": "<path d=\\"M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z\\"/><circle cx=\\"13.5\\" cy=\\"6.5\\" r=\\".5\\" fill=\\"currentColor\\"/><circle cx=\\"17.5\\" cy=\\"10.5\\" r=\\".5\\" fill=\\"currentColor\\"/><circle cx=\\"6.5\\" cy=\\"12.5\\" r=\\".5\\" fill=\\"currentColor\\"/><circle cx=\\"8.5\\" cy=\\"7.5\\" r=\\".5\\" fill=\\"currentColor\\"/>",
		"gamepad-2": "<line x1=\\"6\\" x2=\\"10\\" y1=\\"11\\" y2=\\"11\\"/><line x1=\\"8\\" x2=\\"8\\" y1=\\"9\\" y2=\\"13\\"/><line x1=\\"15\\" x2=\\"15.01\\" y1=\\"12\\" y2=\\"12\\"/><line x1=\\"18\\" x2=\\"18.01\\" y1=\\"10\\" y2=\\"10\\"/><path d=\\"M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z\\"/>",
		"rocket": "<path d=\\"M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5\\"/><path d=\\"M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09\\"/><path d=\\"M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z\\"/><path d=\\"M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05\\"/>",
		"wrench": "<path d=\\"M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z\\"/>",
		"leaf": "<path d=\\"M11 20a10 10 0 0010-10 25.9 25.9 0 00-1.04-7.281 1 1 0 00-1.755-.325C15.833 5.5 13 5.5 9.8 6.1A7 7 0 0011 20\\"/><path d=\\"M2 21a5 5 0 012.911-4.544C7.613 15.212 8.351 15.24 11 13\\"/>",
		"users": "<path d=\\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\\"/><path d=\\"M16 3.128a4 4 0 0 1 0 7.744\\"/><path d=\\"M22 21v-2a4 4 0 0 0-3-3.87\\"/><circle cx=\\"9\\" cy=\\"7\\" r=\\"4\\"/>"
	};
	/** In every component. For \`hidden\` to hide it as any element: each sets its own \`display\`, which wins over the
	* browser's; not \`until-found\`, which the browser hides by \`content-visibility\`, findable. Sizes as NextTodo's
	* own, whose parts they take, have them. Icons in the theme's strokes, but those of a width of their own. */
	const COMMON = \`:host([hidden]:not([hidden="until-found" i])) { display: none; }
  * { box-sizing: border-box; }
  /* Safari's own was 2px. */
  :is(button, input, textarea) { margin: 0; }
  svg[stroke-width="1.8"] { stroke-width: var(--nt-icon-stroke); }\`;
	/** The icons folders can have (docs/ui.md#文件夹的颜色和图标), by their code, as \`nt-glyph\` draws them: of
	* \`ICONS\`, as NextTodo draws them for folders. */
	const GLYPHS = {
		briefcase: "briefcase",
		"graduation-cap": "graduation-cap",
		book: "book-open",
		pen: "pen-line",
		file: "file-text",
		laptop: "laptop",
		code: "code",
		flask: "flask-conical",
		calculator: "calculator",
		lightbulb: "lightbulb",
		target: "target",
		house: "house",
		cart: "shopping-cart",
		utensils: "utensils",
		coffee: "coffee",
		shirt: "shirt",
		baby: "baby",
		paw: "paw-print",
		heart: "heart",
		gift: "gift",
		dumbbell: "dumbbell",
		bike: "bike",
		"heart-pulse": "heart-pulse",
		pill: "pill",
		wallet: "wallet",
		"piggy-bank": "piggy-bank",
		plane: "plane",
		car: "car",
		"map-pin": "map-pin",
		music: "eighth-notes",
		camera: "camera",
		palette: "palette",
		gamepad: "gamepad-2",
		star: "star",
		flag: "flag",
		rocket: "rocket",
		trophy: "trophy",
		wrench: "wrench",
		leaf: "leaf",
		users: "users"
	};
	const svg = (name, size, stroke = 1.8) => \`<svg xmlns="http://www.w3.org/2000/svg" width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="\${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">\${ICONS[name] ?? ""}</svg>\`;
	/** An element drawn in a closed shadow root from \`html\`, again as its attributes in \`watched\` change. */
	function define(name, watched, draw, css, setUp) {
		const roots = /* @__PURE__ */ new WeakMap();
		customElements.define(name, class extends HTMLElement {
			static observedAttributes = watched;
			connectedCallback() {
				if (roots.has(this)) return;
				const root = shadow(this);
				roots.set(this, root);
				root.innerHTML = \`<style>\${COMMON} \${css}</style><div class="in"></div>\`;
				this.redraw();
				setUp?.(this, root);
			}
			attributeChangedCallback(_, was, now) {
				if (was !== now) this.redraw();
			}
			redraw() {
				const inner = roots.get(this)?.querySelector(".in");
				if (inner) inner.innerHTML = draw(this);
			}
		});
	}
	/** \`el\`'s attribute \`aria-<name>\`, none for null: written as one, as Firefox before 119 doesn't make one of
	* \`el.ariaLabel\` and the like (docs/web.md#浏览器). */
	const aria = (el, name, value) => value === null ? el.removeAttribute(\`aria-\${name}\`) : el.setAttribute(\`aria-\${name}\`, value);
	const text = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll("\\"", "&quot;");
	define("nt-icon", ["name", "size"], (h) => svg(h.getAttribute("name") ?? "", Number(h.getAttribute("size")) || 20), ":host { display: inline-flex; vertical-align: middle; } .in { display: contents; }");
	/** A colour folders can have, as \`nt-glyph\` draws it: a preset as the theme has it, one's own as it is; none for
	* anything else, a preset of a newer version say. */
	const glyphColor = (color) => /^#[0-9a-f]{6}$/i.test(color) ? color : /^[a-z]+$/.test(color) ? \`var(--nt-color-\${color})\` : null;
	define("nt-glyph", [
		"icon",
		"color",
		"size"
	], (h) => {
		const color = glyphColor(h.getAttribute("color") ?? "");
		const code = h.getAttribute("icon") ?? "";
		const icon = svg(Object.hasOwn(GLYPHS, code) ? GLYPHS[code] : "folder", Number(h.getAttribute("size")) || 20);
		return color ? \`<span class="tint" style="color: \${color}">\${icon}</span>\` : icon;
	}, ":host { display: inline-flex; vertical-align: middle; } .in, .tint { display: contents; }");
	define("nt-button", [
		"variant",
		"disabled",
		"aria-label"
	], (h) => {
		const variant = h.getAttribute("variant");
		const look = variant === "tonal" ? "tonal" : variant === "text" || variant === "danger" ? "" : "filled";
		const label = h.getAttribute("aria-label");
		return \`<button class="press \${look}" \${h.hasAttribute("disabled") ? "disabled" : ""} \${label === null ? "" : \`aria-label="\${text(label)}"\`}><slot></slot></button>\`;
	}, \`:host { display: inline-flex; } .in { display: contents; }
   button { position: relative; flex: auto; min-height: 40px; padding: 0 20px; border: 0; border-radius: var(--nt-radius-button); font: inherit; font-size: 14px; font-weight: 600; white-space: nowrap; cursor: pointer;
     display: inline-flex; align-items: center; justify-content: center; gap: 8px; color: var(--nt-on-primary); background: var(--nt-primary); }
   /* Shaded under the pointer, as NextTodo's buttons; the plain ones as they are pressed too. */
   button::after { content: ""; position: absolute; inset: 0; border-radius: inherit; background: currentColor; opacity: 0; transition: opacity .15s; pointer-events: none; }
   @media (hover: hover) { button:not(:disabled):hover::after { opacity: .08; } }
   :host(:is([variant="text"], [variant="danger"])) button:not(:disabled):active::after { opacity: .12; }
   :host([variant="text"]) button { color: var(--nt-primary); background: none; padding: 0 14px; }
   :host([variant="danger"]) button { color: var(--nt-error); background: none; padding: 0 14px; }
   button:disabled { opacity: .45; cursor: default; }
   button:focus-visible { outline: 2px solid var(--nt-primary); outline-offset: 2px; }\`);
	define("nt-row", ["clickable", "chevron"], (h) => \`<div class="row" \${h.hasAttribute("clickable") ? "role=\\"button\\" tabindex=\\"0\\"" : ""}><div class="main"><slot></slot><div class="sub"><slot name="sub"></slot></div></div><slot name="end"></slot>\${h.hasAttribute("chevron") ? svg("chevron-right", 18) : ""}</div>\`, \`:host { display: block; background-color: var(--nt-group); -webkit-backdrop-filter: var(--nt-card-backdrop); backdrop-filter: var(--nt-card-backdrop); }
   :host(:first-of-type) { border-top-left-radius: var(--nt-radius); border-top-right-radius: var(--nt-radius); }
   :host(:last-of-type) { border-bottom-left-radius: var(--nt-radius); border-bottom-right-radius: var(--nt-radius); }
   .row { position: relative; min-height: 52px; padding: 8px var(--nt-space); display: flex; align-items: center; gap: 12px; border-radius: inherit; isolation: isolate; }
   :host(:not(:first-of-type)) .row::before { content: ""; position: absolute; top: 0; left: var(--nt-separator-inset); right: 0; border-top: .5px solid var(--nt-outline-variant); }
   .row::after { content: ""; position: absolute; z-index: -1; inset: 0; border-radius: inherit; background: var(--nt-press); opacity: 0; transition: opacity .15s; pointer-events: none; }
   @media (hover: hover) { :host([clickable]:hover) .row::after { opacity: 1; } }
   :host([clickable]:active) .row::after { opacity: 1; }
   .main { flex: 1; min-width: 0; }
   .sub { font-size: 13px; color: var(--nt-text-variant); }
   .sub:not(:has(*)) { display: none; }
   svg { color: var(--nt-text-variant); flex: none; }
   :host([clickable]) { cursor: pointer; }
   .row:focus-visible { outline: 2px solid var(--nt-primary); outline-offset: -2px; }\`, (h) => h.addEventListener("keydown", (e) => {
		if (h.hasAttribute("clickable") && (e.key === "Enter" || e.key === " ")) {
			e.preventDefault();
			h.click();
		}
	}));
	/** A group, as NextTodo's: its \`label\` over a card of what is in it, rows say, and under it what is in the slot \`note\`.
	* Apart from one before it, without a label too. Of tasks alone, each its own card where the theme's rows are. */
	var NtCard = class extends HTMLElement {
		static observedAttributes = ["label"];
		#root;
		connectedCallback() {
			if (this.#root) return;
			this.#root = shadow(this);
			this.#root.innerHTML = \`<style>
      :host { display: block; margin-inline: var(--nt-card-margin); }
      \${COMMON}
      .label { overflow-wrap: anywhere; }
      /* Frosted, it holds what a plugin places in it by position: with every theme the same, unfrosted too. */
      .card { position: relative; overflow: clip; background: var(--nt-group); border-radius: var(--nt-radius); box-shadow: var(--nt-card-edge);
        -webkit-backdrop-filter: var(--nt-card-backdrop); backdrop-filter: var(--nt-card-backdrop); }
      :host(:first-child) .apart { margin-top: 0; }
      ::slotted(:is(nt-row, nt-editor)) { background-color: transparent; border-radius: 0; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
    </style><div class="label"></div><div class="card"><slot></slot></div><div class="note"><slot name="note"></slot></div>\`;
			const note = this.#root.querySelector(".note");
			const slot = note.querySelector("slot");
			const fill = () => note.hidden = slot.assignedNodes().length === 0;
			slot.addEventListener("slotchange", fill);
			fill();
			const rows = this.#root.querySelector(".card > slot");
			const tasks = () => {
				const all = rows.assignedNodes();
				const task = (n) => n.nodeName === "NT-TASK";
				rows.parentElement.classList.toggle("tasks", all.some(task) && all.every((n) => task(n) || n.nodeType === Node.TEXT_NODE && !n.textContent?.trim()));
			};
			rows.addEventListener("slotchange", tasks);
			tasks();
			this.#draw();
		}
		attributeChangedCallback() {
			this.#draw();
		}
		#draw() {
			const label = this.#root?.querySelector(".label");
			if (!label) return;
			label.textContent = this.getAttribute("label");
			label.hidden = !label.textContent;
			label.nextElementSibling.classList.toggle("apart", label.hidden);
		}
	};
	customElements.define("nt-card", NtCard);
	/** As tasks' tags and plugins' badges on them: tinted or outlined in their colour, its layer under the text drawn by
	* the parts. */
	define("nt-badge", ["color"], (h) => \`<span class="badge \${[
		"error",
		"warn",
		"neutral"
	].find((c) => c === h.getAttribute("color")) ?? "primary"}"><slot></slot></span>\`, \`:host { display: inline-flex; vertical-align: middle; } .in { display: contents; }
   .badge { position: relative; isolation: isolate; display: inline-flex; align-items: center; line-height: 1; white-space: nowrap; }
   .badge::before { position: absolute; inset: 0; z-index: -1; border-radius: inherit; pointer-events: none; }\`);
	/** The colours of \`nt-progress\` by name, as \`nt-badge\`'s. */
	const TONES = {
		primary: "var(--nt-primary)",
		error: "var(--nt-error)",
		warn: "var(--nt-warn)",
		neutral: "var(--nt-text-variant)"
	};
	/** How far along: \`value\` of \`max\`, 1 unless given, on a bar as rounded as NextTodo's buttons, as tall as the plugin
	* makes it. Filled in one of \`nt-badge\`'s colours by \`color\`, or a folder's as \`nt-glyph\` takes them; in the primary
	* colour for any other, a preset of a newer version say. */
	var NtProgress = class extends HTMLElement {
		static observedAttributes = [
			"value",
			"max",
			"color",
			"aria-label"
		];
		#bar;
		connectedCallback() {
			if (this.#bar) return;
			const root = shadow(this);
			root.innerHTML = \`<style>
      :host { display: block; height: 6px; }
      \${COMMON}
      .bar { position: relative; height: 100%; border-radius: var(--nt-radius-button); overflow: hidden; }
      /* The track: a layer of the text's colour, color-mix() being none in Chromium 99 (docs/web.md#浏览器). */
      .bar::before { content: ""; position: absolute; inset: 0; background: var(--nt-text); opacity: .12; }
      .fill { position: relative; height: 100%; border-radius: inherit; background: var(--fill, var(--nt-primary)); transition: width .3s; }
      @media (prefers-reduced-motion: reduce) { .fill { transition: none; } }
    </style><div class="bar" role="progressbar" aria-valuemin="0"><div class="fill"></div></div>\`;
			this.#bar = root.querySelector(".bar");
			this.#draw();
		}
		attributeChangedCallback() {
			this.#draw();
		}
		#draw() {
			if (!this.#bar) return;
			const max = Number(this.getAttribute("max")) > 0 ? Number(this.getAttribute("max")) : 1;
			const value = Math.min(Math.max(Number(this.getAttribute("value")) || 0, 0), max);
			const color = this.getAttribute("color") ?? "";
			this.#bar.setAttribute("aria-valuemax", String(max));
			this.#bar.setAttribute("aria-valuenow", String(value));
			aria(this.#bar, "label", this.getAttribute("aria-label"));
			const fill = this.#bar.querySelector(".fill");
			fill.style.width = \`\${value / max * 100}%\`;
			fill.style.setProperty("--fill", Object.hasOwn(TONES, color) ? TONES[color] : glyphColor(color));
		}
	};
	customElements.define("nt-progress", NtProgress);
	define("nt-empty", ["icon"], (h) => \`\${h.hasAttribute("icon") ? svg(h.getAttribute("icon"), 40) : ""}<div class="title"><slot></slot></div><div class="sub"><slot name="sub"></slot></div>\`, \`:host { display: block; padding: 48px var(--nt-space); text-align: center; color: var(--nt-text-variant); }
   svg { opacity: .6; margin-bottom: 12px; }
   .title { font-size: 17px; color: var(--nt-text); }
   .sub { margin-top: 4px; font-size: 14px; }\`);
	/** A switch, on with \`checked\`; tells of changes with \`change\`, its \`checked\` changed. Its label is what it holds, or
	* \`aria-label\` where the label is beside it, as in a row. */
	var NtSwitch = class extends HTMLElement {
		static observedAttributes = [
			"checked",
			"disabled",
			"aria-label"
		];
		#button;
		get checked() {
			return this.hasAttribute("checked");
		}
		set checked(on) {
			this.toggleAttribute("checked", on);
		}
		connectedCallback() {
			if (this.#button) return;
			const root = shadow(this);
			root.innerHTML = \`<style>
      :host { display: inline-flex; align-items: center; gap: 12px; cursor: pointer; }
      \${COMMON}
      .switch { position: relative; padding: 0; flex: none; cursor: pointer; }
      .thumb { position: absolute; }
      :host(:empty) #label { display: none; }
      button:disabled { opacity: .45; cursor: default; }
      button:focus-visible { outline: 2px solid var(--nt-primary); outline-offset: 2px; }
    </style><span id="label"><slot></slot></span><button class="switch" role="switch" aria-labelledby="label"><span class="thumb"></span></button>\`;
			this.#button = root.querySelector("button");
			this.#button.addEventListener("click", () => {
				this.checked = !this.checked;
				this.dispatchEvent(new Event("change", { bubbles: true }));
			});
			this.#draw();
		}
		attributeChangedCallback() {
			this.#draw();
		}
		#draw() {
			if (!this.#button) return;
			this.#button.setAttribute("aria-checked", String(this.checked));
			this.#button.classList.toggle("on", this.checked);
			this.#button.disabled = this.hasAttribute("disabled");
			aria(this.#button, "label", this.getAttribute("aria-label"));
		}
	};
	customElements.define("nt-switch", NtSwitch);
	/** A chip, as those of NextTodo's filters: drawn chosen with \`selected\`, which the plugin sets as it is tapped, one of
	* a row chosen or several. */
	var NtChip = class extends HTMLElement {
		static observedAttributes = ["selected", "disabled"];
		#button;
		get selected() {
			return this.hasAttribute("selected");
		}
		set selected(on) {
			this.toggleAttribute("selected", on);
		}
		connectedCallback() {
			if (this.#button) return;
			const root = shadow(this);
			root.innerHTML = \`<style>
      :host { display: inline-flex; max-width: 100%; vertical-align: middle; }
      \${COMMON}
      .chip { position: relative; flex: auto; max-width: 100%; padding-block: 0; display: inline-flex; align-items: center; justify-content: center; gap: 6px; font: inherit; white-space: nowrap; cursor: pointer; }
      /* Shaded under the pointer, as NextTodo's. */
      .chip::after { content: ""; position: absolute; inset: 0; border-radius: inherit; background: currentColor; opacity: 0; transition: opacity .15s; pointer-events: none; }
      @media (hover: hover) { .chip:not(:disabled):hover::after { opacity: .08; } }
      .chip:disabled { opacity: .45; cursor: default; }
      .chip:focus-visible { outline: 2px solid var(--nt-primary); outline-offset: 2px; }
    </style><button class="chip"><slot></slot></button>\`;
			this.#button = root.querySelector("button");
			this.#draw();
		}
		attributeChangedCallback() {
			this.#draw();
		}
		#draw() {
			if (!this.#button) return;
			this.#button.classList.toggle("on", this.selected);
			this.#button.setAttribute("aria-pressed", String(this.selected));
			this.#button.disabled = this.hasAttribute("disabled");
		}
	};
	customElements.define("nt-chip", NtChip);
	/** One of its \`option\`s chosen, by \`value\`, a mark sliding to it as NextTodo's; tells of changes with \`change\`. */
	var NtSegmented = class extends HTMLElement {
		static observedAttributes = ["value"];
		#seg;
		get value() {
			return this.getAttribute("value") ?? "";
		}
		set value(v) {
			this.setAttribute("value", v);
		}
		connectedCallback() {
			if (this.#seg) return;
			const root = shadow(this);
			root.innerHTML = \`<style>
      :host { display: inline-flex; }
      \${COMMON}
      .seg { position: relative; flex: 1; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }
      .seg::before { content: ""; position: absolute; transform: translateX(calc(var(--i) * 100%)); }
      .seg:not(:has(.on))::before { opacity: 0; }
      button { position: relative; min-width: 0; padding: 0 14px; border: 0; font: inherit; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; background: none; cursor: pointer; }
      button:focus-visible { outline: 2px solid var(--nt-primary); }
    </style><div class="seg"></div>\`;
			this.#seg = root.querySelector(".seg");
			this.#seg.addEventListener("click", (e) => {
				const b = e.target.closest("button");
				if (!b || b.dataset.value === this.value) return;
				this.value = b.dataset.value;
				this.dispatchEvent(new Event("change", { bubbles: true }));
			});
			new MutationObserver((changes) => changes.some((c) => c.type !== "attributes" || c.target !== this) && this.#draw()).observe(this, {
				childList: true,
				subtree: true,
				characterData: true,
				attributes: true
			});
			this.#draw();
		}
		attributeChangedCallback() {
			this.#mark();
		}
		#draw() {
			if (!this.#seg) return;
			const options = [...this.querySelectorAll("option")];
			this.#seg.innerHTML = options.map((o) => \`<button data-value="\${text(o.value)}">\${text(o.textContent ?? "")}</button>\`).join("");
			this.#seg.style.setProperty("--n", String(options.length));
			this.#mark();
		}
		#mark() {
			const buttons = [...this.#seg?.querySelectorAll("button") ?? []];
			for (const b of buttons) {
				const on = b.dataset.value === this.value;
				b.classList.toggle("on", on);
				b.setAttribute("aria-pressed", String(on));
			}
			this.#seg?.style.setProperty("--i", String(Math.max(0, buttons.findIndex((b) => b.dataset.value === this.value))));
		}
	};
	customElements.define("nt-segmented", NtSegmented);
	/** One of its \`option\`s, by \`value\`, in a box as NextTodo's dropdowns, chosen from NextTodo's menu
	* (\`nt.ui.choose\`); tells of changes with \`change\`. */
	var NtSelect = class extends HTMLElement {
		static observedAttributes = [
			"value",
			"disabled",
			"aria-label"
		];
		#root;
		get value() {
			return this.getAttribute("value") ?? "";
		}
		set value(v) {
			this.setAttribute("value", v);
		}
		connectedCallback() {
			if (this.#root) return;
			this.#root = shadow(this, { delegatesFocus: true });
			this.#root.innerHTML = \`<style>
      :host { display: inline-flex; min-width: 0; }
      \${COMMON}
      button { flex: 1; min-width: 0; height: 48px; padding: 0 14px; border: 1px solid var(--nt-outline-variant); border-radius: var(--nt-radius-small);
        font: var(--nt-font-weight) var(--nt-font-size) var(--nt-font); color: var(--nt-text); background: var(--nt-group); cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 8px; text-align: left; }
      span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      svg { flex: none; color: var(--nt-outline); }
      button:focus-visible { outline: none; border-color: var(--nt-primary); }
      button:disabled { opacity: .45; cursor: default; }
    </style><button role="combobox" aria-expanded="false"><span></span>\${svg("chevrons-up-down", 16)}</button>\`;
			const button = this.#root.querySelector("button");
			button.addEventListener("keydown", (e) => {
				if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
				e.preventDefault();
				button.click();
			});
			button.addEventListener("click", async () => {
				const options = [...this.querySelectorAll("option")].map((o) => ({
					value: o.value,
					label: o.label
				}));
				button.setAttribute("aria-expanded", "true");
				const chosen = await nt.ui.choose(options, {
					at: this,
					value: this.value
				}).finally(() => button.setAttribute("aria-expanded", "false"));
				if (!this.isConnected) return;
				button.focus();
				if (chosen === null || chosen === this.value) return;
				this.value = chosen;
				this.dispatchEvent(new Event("change", { bubbles: true }));
			});
			new MutationObserver(() => this.#draw()).observe(this, {
				childList: true,
				subtree: true,
				characterData: true,
				attributes: true
			});
			this.#draw();
		}
		attributeChangedCallback() {
			this.#draw();
		}
		#draw() {
			if (!this.#root) return;
			this.#root.querySelector("span").textContent = [...this.querySelectorAll("option")].find((o) => o.value === this.value)?.label ?? "";
			const button = this.#root.querySelector("button");
			button.disabled = this.hasAttribute("disabled");
			aria(button, "label", this.getAttribute("aria-label"));
		}
	};
	customElements.define("nt-select", NtSelect);
	/** A number from \`min\` to \`max\` as NextTodo's steppers: − and + go \`step\` at a time, or it is typed, one out
	* of range taking the nearest bound; tells of changes with \`change\`. */
	var NtStepper = class extends HTMLElement {
		static observedAttributes = [
			"value",
			"min",
			"max",
			"step",
			"aria-label"
		];
		#root;
		get value() {
			return this.#number("value", 0);
		}
		set value(v) {
			this.setAttribute("value", String(v));
		}
		#number(name, otherwise) {
			const n = Number(this.getAttribute(name) ?? NaN);
			return Number.isFinite(n) ? n : otherwise;
		}
		connectedCallback() {
			if (this.#root) return;
			this.#root = shadow(this, { delegatesFocus: true });
			const [less, more] = nt.context.language === "en" ? ["Decrease", "Increase"] : ["减少", "增加"];
			this.#root.innerHTML = \`<style>
      :host { display: inline-flex; align-items: center; padding: 2px; border-radius: 10px; background: var(--nt-surface-container); }
      \${COMMON}
      button { width: 30px; height: 30px; padding: 0; border: 0; border-radius: 8px; display: grid; place-items: center; color: var(--nt-text); background: none; cursor: pointer; }
      button:disabled { color: var(--nt-outline); opacity: .5; cursor: default; }
      button:not(:disabled):active { background: var(--nt-press); }
      button:focus-visible { outline: 2px solid var(--nt-primary); }
      input { height: 30px; padding: 0; border: 0; outline: none; background: none; text-align: center;
        font: 600 15px var(--nt-font); font-variant-numeric: tabular-nums; color: var(--nt-text); }
    </style><button aria-label="\${less}">\${svg("minus", 16)}</button><input inputmode="numeric" /><button aria-label="\${more}">\${svg("plus", 16)}</button>\`;
			const [down, up] = this.#root.querySelectorAll("button");
			const input = this.#root.querySelector("input");
			const set = (n) => {
				const v = Math.min(this.#number("max", Infinity), Math.max(this.#number("min", -Infinity), n));
				if (v === this.value) return;
				this.value = v;
				this.dispatchEvent(new Event("change", { bubbles: true }));
			};
			const step = () => this.#number("step", 1);
			down.addEventListener("click", () => set(this.value - step()));
			up.addEventListener("click", () => set(this.value + step()));
			input.addEventListener("input", () => {
				const max = this.#number("max", Infinity);
				const typed = input.value.replace(/\\D/g, "");
				input.value = Number(typed) > max ? String(max) : typed;
				if (input.value) set(Number(input.value));
			});
			input.addEventListener("blur", () => this.#draw());
			this.#draw();
		}
		attributeChangedCallback() {
			this.#draw();
		}
		#draw() {
			if (!this.#root) return;
			const [down, up] = this.#root.querySelectorAll("button");
			const input = this.#root.querySelector("input");
			const [min, max, step] = [
				this.#number("min", -Infinity),
				this.#number("max", Infinity),
				this.#number("step", 1)
			];
			down.disabled = this.value - step < min;
			up.disabled = this.value + step > max;
			input.style.width = \`\${String(Number.isFinite(max) ? max : this.value).length + 1}ch\`;
			aria(input, "label", this.getAttribute("aria-label"));
			if (this.#root.activeElement !== input) input.value = String(this.value);
		}
	};
	customElements.define("nt-stepper", NtStepper);
	/** A time of day by \`value\`, \`HH:MM\`, "" for none, which it can come to if \`optional\`, as the time of a task's dates:
	* picked from NextTodo's time menu (\`nt.ui.pickTime\`); tells of changes with \`change\`. */
	var NtTime = class extends HTMLElement {
		static observedAttributes = [
			"value",
			"disabled",
			"aria-label"
		];
		#root;
		get value() {
			return this.getAttribute("value") ?? "";
		}
		set value(v) {
			this.setAttribute("value", v);
		}
		connectedCallback() {
			if (this.#root) return;
			this.#root = shadow(this, { delegatesFocus: true });
			this.#root.innerHTML = \`<style>
      :host { display: inline-flex; }
      \${COMMON}
      button { display: inline-flex; align-items: center; gap: 4px; min-height: 36px; padding: 0 6px 0 10px; border: 0; border-radius: var(--nt-radius-small);
        font: var(--nt-font-weight) var(--nt-font-size) var(--nt-font); font-variant-numeric: tabular-nums; color: var(--nt-text-variant); background: none; cursor: pointer; transition: background-color .15s; }
      @media (hover: hover) { button:not(:disabled):hover { background: var(--nt-press); } }
      button:not(:disabled):active { background: var(--nt-press); }
      svg { flex: none; color: var(--nt-outline); }
      button:disabled { opacity: .45; cursor: default; }
      button:focus-visible { outline: 2px solid var(--nt-primary); outline-offset: -2px; }
    </style><button aria-haspopup="dialog" aria-expanded="false"><span></span>\${svg("chevrons-up-down", 16)}</button>\`;
			const button = this.#root.querySelector("button");
			button.addEventListener("click", async () => {
				button.setAttribute("aria-expanded", "true");
				const picked = await nt.ui.pickTime({
					at: this,
					value: this.value,
					optional: this.hasAttribute("optional")
				}).finally(() => button.setAttribute("aria-expanded", "false"));
				if (!this.isConnected) return;
				button.focus();
				if (picked === null || picked === this.value) return;
				this.value = picked;
				this.dispatchEvent(new Event("change", { bubbles: true }));
			});
			this.#draw();
		}
		attributeChangedCallback() {
			this.#draw();
		}
		#draw() {
			if (!this.#root) return;
			this.#root.querySelector("span").textContent = this.value || (nt.context.language === "en" ? "No time" : "不设时间");
			const button = this.#root.querySelector("button");
			button.disabled = this.hasAttribute("disabled");
			aria(button, "label", this.getAttribute("aria-label"));
		}
	};
	customElements.define("nt-time", NtTime);
	/** The height of a wheel's row, as NextTodo's (day-time.tsx's \`ROW\`). */
	const ROW = 40;
	/** One of its \`option\`s, by \`value\`, on a wheel as those of NextTodo's time menu: the one scrolled into the band across
	* its middle is chosen as it comes to rest, as is one tapped; the arrow keys move it by one. Tells of changes with
	* \`change\`. */
	var NtWheel = class extends HTMLElement {
		static observedAttributes = ["value", "aria-label"];
		#col;
		#settle = 0;
		get value() {
			return this.getAttribute("value") ?? "";
		}
		set value(v) {
			this.setAttribute("value", v);
		}
		connectedCallback() {
			if (this.#col) return;
			const root = shadow(this, { delegatesFocus: true });
			root.innerHTML = \`<style>
      :host { display: inline-block; position: relative; min-width: 64px; vertical-align: middle; }
      \${COMMON}
      .band { position: absolute; left: 0; right: 0; top: 80px; height: \${ROW}px; border-radius: 10px; background: var(--nt-primary); opacity: .12; pointer-events: none; }
      .col { height: 200px; overflow-y: auto; display: flex; flex-direction: column; scroll-snap-type: y mandatory; overscroll-behavior: contain; overflow-anchor: none; scrollbar-width: none;
        -webkit-mask-image: linear-gradient(transparent, #000 30%, #000 70%, transparent); mask-image: linear-gradient(transparent, #000 30%, #000 70%, transparent); }
      .col::-webkit-scrollbar { display: none; }
      .col::before, .col::after { content: ""; flex: none; height: 80px; }
      button { flex: none; height: \${ROW}px; padding: 0 12px; border: 0; border-radius: 10px; scroll-snap-align: center; font: inherit; font-size: 17px; font-variant-numeric: tabular-nums;
        white-space: nowrap; color: var(--nt-text-variant); background: none; cursor: pointer; outline: none; transition: background-color .15s, color .15s; }
      button.on { color: var(--nt-primary); font-weight: 600; }
      button:focus-visible { box-shadow: inset 0 0 0 2px var(--nt-primary); }
      @media (hover: hover) { button:not(.on):hover { background: var(--nt-press); } }
    </style><div class="band"></div><div class="col" role="group"></div>\`;
			const col = this.#col = root.querySelector(".col");
			const buttons = () => [...col.querySelectorAll("button")];
			const choose = (b) => {
				if (!b || b.dataset.value === this.value) return;
				this.value = b.dataset.value;
				this.dispatchEvent(new Event("change", { bubbles: true }));
			};
			col.addEventListener("scroll", () => {
				clearTimeout(this.#settle);
				this.#settle = window.setTimeout(() => col.clientHeight && choose(buttons()[Math.round(col.scrollTop / ROW)]), 120);
			});
			col.addEventListener("click", (e) => choose(e.target.closest("button") ?? void 0));
			col.addEventListener("keydown", (e) => {
				const all = buttons();
				const to = all[all.findIndex((b) => b.dataset.value === this.value) + (e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : NaN)];
				if (!to) return;
				e.preventDefault();
				choose(to);
				to.focus({ preventScroll: true });
			});
			new ResizeObserver(() => this.#turn(false)).observe(col);
			new MutationObserver((changes) => changes.some((c) => c.type !== "attributes" || c.target !== this) && this.#draw()).observe(this, {
				childList: true,
				subtree: true,
				characterData: true,
				attributes: true
			});
			this.#draw();
		}
		attributeChangedCallback(name) {
			if (name === "value") this.#mark(true);
			else this.#draw();
		}
		disconnectedCallback() {
			clearTimeout(this.#settle);
		}
		#draw() {
			const col = this.#col;
			if (!col) return;
			const focused = this.#focused();
			aria(col, "label", this.getAttribute("aria-label"));
			col.innerHTML = [...this.querySelectorAll("option")].map((o) => \`<button data-value="\${text(o.value)}">\${text(o.label)}</button>\`).join("");
			this.#mark(false, focused);
		}
		#focused() {
			return !!this.#col?.contains(this.#col.getRootNode().activeElement);
		}
		#mark(gliding, focused = this.#focused()) {
			const col = this.#col;
			if (!col) return;
			for (const b of col.querySelectorAll("button")) {
				const on = b.dataset.value === this.value;
				b.classList.toggle("on", on);
				b.setAttribute("aria-pressed", String(on));
				b.tabIndex = on ? 0 : -1;
				if (on && focused) b.focus({ preventScroll: true });
			}
			this.#turn(gliding);
		}
		#turn(gliding) {
			const col = this.#col;
			const at = [...col.querySelectorAll("button")].findIndex((b) => b.dataset.value === this.value);
			if (at < 0) return;
			col.scrollTo({
				top: at * ROW,
				behavior: gliding && !still() ? "smooth" : "auto"
			});
		}
	};
	customElements.define("nt-wheel", NtWheel);
	/** The data, shared by the task rows of the frame, read again once it changes; those shown, wherever they are, in the
	* plugin's own shadow roots too. */
	let data;
	const shownTasks = /* @__PURE__ */ new Set();
	nt.on("data", () => {
		data = void 0;
		for (const row of shownTasks) row.draw();
	});
	/** Whether more than one finger has been on the screen since the first of those on it touched it, anywhere in the frame:
	* a pinch, which swipes no task row (ui/swipe.ts \`watchPinches\`). */
	let fingers = false;
	addEventListener("touchstart", (e) => void (fingers = e.touches.length > 1), {
		capture: true,
		passive: true
	});
	const pinching = (e) => e.pointerType === "touch" && fingers;
	nt.on("context", () => {
		for (const row of shownTasks) row.draw();
	});
	/** Under a task row swiped, what a swipe each way does, as in NextTodo's lists: its icon, its name in Chinese and in
	* English, and its colour. */
	const SWIPES = {
		done: [
			"check",
			"完成",
			"Done",
			"var(--nt-primary)"
		],
		reschedule: [
			"calendar-arrow-right",
			"以后再做",
			"Later",
			"var(--nt-warn)"
		],
		move: [
			"folder-input",
			"移动到",
			"Move to",
			"var(--nt-outline)"
		],
		star: [
			"star",
			"标星",
			"Star",
			"var(--nt-warn)"
		],
		copy: [
			"copy",
			"复制标题",
			"Copy title",
			"var(--nt-outline)"
		],
		more: [
			"ellipsis",
			"更多",
			"More",
			"var(--nt-outline)"
		],
		delete: [
			"trash-2",
			"删除",
			"Delete",
			"var(--nt-error)"
		]
	};
	/** How far a row is swiped for it to do what that side does. */
	const SWIPED_PX = 90;
	/** A task's row, as NextTodo's lists show it: its state, title and deadline; opened in NextTodo when clicked. With
	* \`swipe\`, swiped as the lists' rows are, by a finger or a pen, as set on this device (\`nt.context.swipe\`): NextTodo
	* does it (\`nt.ui.swipe\`). With \`read\`. */
	var NtTask = class extends HTMLElement {
		static observedAttributes = ["task", "swipe"];
		#root;
		/** Which ways it swipes now, as drawn. */
		#sides = {
			left: false,
			right: false
		};
		/** The finger or pen on it, on the row of \`task\`, once sideways \`active\`. */
		#press = null;
		/** Whether a swipe just ended, which is then not also a click. */
		#swiped = false;
		#release;
		connectedCallback() {
			shownTasks.add(this);
			if (!this.#root) {
				this.#root = shadow(this);
				this.addEventListener("click", () => this.#swiped || void nt.ui.open(this.getAttribute("task") ?? ""));
				this.#swipes();
			}
			this.draw();
		}
		disconnectedCallback() {
			shownTasks.delete(this);
			this.#press = null;
		}
		attributeChangedCallback() {
			this.draw();
		}
		async draw() {
			if (!this.#root) return;
			const id = this.getAttribute("task");
			const t = (await (data ??= nt.data())).tasks.find((t) => t.id === id);
			const paused = t?.status === "paused";
			const due = paused ? nt.context.language === "en" ? "Paused" : "已暂停" : t?.due ? await nt.format.due(t.due) : "";
			const can = (a) => !!t && this.hasAttribute("swipe") && !!a && !(a === "done" && paused) && !(a === "reschedule" && t.done_at !== null);
			const { left, right } = nt.context.swipe;
			this.#sides = {
				left: can(left),
				right: can(right)
			};
			this.#release?.();
			this.#release = this.#sides.left || this.#sides.right ? takeMoves(this, () => !!this.#press?.active) : void 0;
			const under = (a, on) => {
				if (!a || !on) return "<span></span>";
				const [icon, zh, en, color] = a === "star" && t?.starred ? [
					"star-off",
					"取消标星",
					"Unstar",
					SWIPES.star[3]
				] : SWIPES[a];
				return \`<span style="background: \${color}">\${svg(icon, 18)}\${text(nt.context.language === "en" ? en : zh)}</span>\`;
			};
			this.#root.innerHTML = \`<style>
      :host { position: relative; display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 8px var(--nt-space); cursor: pointer; }
      \${COMMON}
      :host(:active) { background: var(--nt-press); }
      :host([swipe]) { overflow: hidden; touch-action: pan-y pinch-zoom; }
      .check { flex: none; display: grid; place-items: center; place-content: center; }
      .paused ~ .title { color: var(--nt-text-variant); }
      .title { flex: 0 1 auto; min-width: 0; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
      /* Whole however long the title before it, as in the lists (docs/design/tags.md#星标). */
      .star { flex: none; display: inline-flex; margin-inline-start: -8px; color: var(--nt-color-amber); }
      .star svg { fill: currentColor; }
      .done ~ .title, .dropped ~ .title { color: var(--nt-text-variant); text-decoration: line-through; }
      .due { margin-inline-start: auto; font-size: 13px; color: var(--nt-text-variant); white-space: nowrap; }
      /* Under it while swiped, the left half what a swipe to the right does, the right half the other. */
      .under { position: absolute; inset: 0; display: none; font-size: 14px; font-weight: 600; color: var(--nt-surface); }
      .under span { flex: 1; display: inline-flex; align-items: center; gap: 6px; padding: 0 20px; }
      .under span + span { flex-direction: row-reverse; }
      .moves { position: relative; transition: transform .25s cubic-bezier(.2, .9, .25, 1); }
      .face { position: absolute; inset: 0; display: none; background: linear-gradient(var(--nt-group), var(--nt-group)), var(--nt-surface); }
      .swiping:is(.under, .face) { display: flex; }
      .moves.swiping { transition: none; }
      @media (prefers-reduced-motion: reduce) { .moves { transition: none; } }
    </style>\${t ? \`<span class="under">\${under(right, this.#sides.right)}\${under(left, this.#sides.left)}</span><span class="face moves"></span><span class="check moves \${t.status}">\${paused ? svg("pause", 12, 2.6) : svg(t.status === "dropped" ? "x" : "check", 15, 2.6)}</span><span class="title moves">\${text(t.title)}</span>\${t.starred ? \`<span class="star moves">\${svg("star", 14)}</span>\` : ""}<span class="due moves">\${text(due)}</span>\` : ""}\`;
		}
		/** Follows one finger, or pen, sideways once it goes so, where there is something to do that way; a second finger
		* anywhere, a pinch, takes it back. Up and down the page scrolls. */
		#swipes() {
			/** Moves it \`dx\` sideways, what is under it showing; back in place with none. */
			const slide = (dx) => {
				for (const el of this.#root.querySelectorAll(".under, .moves")) {
					el.classList.toggle("swiping", dx !== null);
					if (el.classList.contains("moves")) el.style.transform = dx ? \`translateX(\${dx}px)\` : "";
				}
			};
			/** Ends the swipe of \`e\`'s pointer, doing what it is swiped to if \`done\`. */
			const end = (e, done) => {
				const ended = this.#press;
				if (ended?.id !== e.pointerId) return;
				this.#press = null;
				if (!ended.active) return;
				this.#swiped = true;
				setTimeout(() => this.#swiped = false, 50);
				slide(null);
				if (done && !pinching(e) && Math.abs(ended.dx) > SWIPED_PX && ended.task === this.getAttribute("task")) nt.ui.swipe(ended.task ?? "", ended.dx > 0 ? "right" : "left", { at: this });
			};
			this.addEventListener("pointerdown", (e) => {
				if (!this.#press?.active && e.pointerType !== "mouse" && e.isPrimary && this.hasAttribute("swipe")) this.#press = {
					id: e.pointerId,
					task: this.getAttribute("task"),
					x: e.clientX,
					y: e.clientY,
					dx: 0,
					active: false
				};
			});
			this.addEventListener("pointermove", (e) => {
				const s = this.#press;
				if (s?.id !== e.pointerId) return;
				if (pinching(e)) return end(e, false);
				let dx = e.clientX - s.x;
				if (!s.active) {
					const sideways = goesSideways(dx, e.clientY - s.y);
					if (sideways === null) return;
					if (!sideways || !(dx > 0 ? this.#sides.right : this.#sides.left)) return void (this.#press = null);
					s.active = true;
					take(e);
					this.setPointerCapture(e.pointerId);
				}
				if (!(dx > 0 ? this.#sides.right : this.#sides.left)) dx = 0;
				s.dx = dx;
				slide(dx);
			});
			this.addEventListener("pointerup", (e) => end(e, true));
			this.addEventListener("pointercancel", (e) => end(e, false));
		}
	};
	customElements.define("nt-task", NtTask);
	/** Those shown, wherever they are, in the plugin's own shadow roots too: read again as something changes. */
	const shownCards = /* @__PURE__ */ new Set();
	nt.on("data", () => {
		for (const card of shownCards) card.draw();
	});
	/** How often a card that says something else later looks at the time, at least: a timer stands still while a computer sleeps. */
	const LOOK_MS = 6e4;
	/** Card \`name\` of plugin \`plugin\`, as NextTodo draws one (docs/ui/plugins.md#卡片), as it is now: its HTML, if any, in a shadow root
	* of its own with that plugin's style sheet, which reaches nothing else; nothing where there is no such card. Opens that
	* plugin when clicked. One of another plugin's with \`read\` and no scope: where the user has set one since, say, it says why it
	* isn't shown, in its place, and the rest of the page goes on. */
	var NtPluginCard = class extends HTMLElement {
		static observedAttributes = ["plugin", "name"];
		#root;
		#asked = 0;
		#changing;
		connectedCallback() {
			shownCards.add(this);
			if (!this.#root) {
				this.#root = shadow(this);
				this.addEventListener("click", () => {
					if (this.#root?.querySelector(".card")) nt.ui.go("plugin", { id: this.getAttribute("plugin") ?? "" });
				});
				this.addEventListener("keydown", (e) => {
					if (e.key !== "Enter" && e.key !== " ") return;
					e.preventDefault();
					this.click();
				});
			}
			this.draw();
		}
		disconnectedCallback() {
			shownCards.delete(this);
			clearTimeout(this.#changing);
		}
		attributeChangedCallback() {
			this.draw();
		}
		/** Draws it again \`at\` then, while it shows. */
		#changes(at) {
			clearTimeout(this.#changing);
			this.#changing = setTimeout(() => Date.now() < at ? this.#changes(at) : void this.draw(), Math.min(at - Date.now(), LOOK_MS));
		}
		async draw() {
			if (!this.#root) return;
			const asked = ++this.#asked;
			const [plugin, name] = [this.getAttribute("plugin"), this.getAttribute("name")];
			const got = plugin && name ? await nt.plugins.card(plugin, name).catch((e) => e) : void 0;
			if (asked !== this.#asked) return;
			const card = got instanceof Error ? void 0 : got;
			const { face: c, until } = card ? faceAt(card, Date.now()) : {};
			if (until !== void 0 && this.isConnected) this.#changes(until);
			const why = got instanceof Error ? \`<div class="why">\${text(got.message)}</div>\` : "";
			const drawn = !c ? why : \`<div class="card" role="button" tabindex="0" aria-label="\${text([
				c.title,
				c.value,
				c.text
			].filter(Boolean).join(nt.context.language === "en" ? ", " : "，"))}">\${c.html ? "<div class=\\"own\\"></div>" : \`<div class="title">\${text(c.title)}</div>\${c.value ? \`<div class="value">\${text(c.value)}</div>\` : ""}<div class="text">\${text(c.text)}</div>\${c.progress === void 0 ? "" : \`<nt-progress value="\${c.progress}"></nt-progress>\`}\`}</div>\`;
			this.#root.innerHTML = \`<style>
      :host { display: block; }
      \${COMMON}
      .card { --nt-card-padding-x: var(--nt-space); --nt-card-padding-y: 12px; cursor: pointer; }
      .why { font-size: 13px; overflow-wrap: anywhere; color: var(--nt-text-variant); }
      :is(.card, .why) { position: relative; isolation: isolate; height: 100%; padding: 12px var(--nt-space); overflow: hidden; contain: layout paint;
        background: var(--nt-group); border-radius: var(--nt-radius); box-shadow: var(--nt-card-edge);
        -webkit-backdrop-filter: var(--nt-card-backdrop); backdrop-filter: var(--nt-card-backdrop); }
      .card::after { content: ""; position: absolute; z-index: -1; inset: 0; border-radius: inherit; background: var(--nt-press); opacity: 0; transition: opacity .15s; pointer-events: none; }
      @media (hover: hover) { .card:hover::after { opacity: 1; } }
      .card:active::after { opacity: 1; }
      .card:focus-visible { outline: 2px solid var(--nt-primary); outline-offset: -2px; }
      .own { height: 100%; container-type: inline-size; }
      .title { font-size: 13px; color: var(--nt-text-variant); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .value { margin-top: 2px; font-size: 28px; font-weight: 600; line-height: 1.2; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .text { margin-top: 4px; white-space: pre-line; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
      nt-progress { margin-top: 10px; }
    </style>\${drawn}\`;
			if (!card || !c?.html) return;
			const own = this.#root.querySelector(".own").attachShadow({ mode: "closed" });
			fill(own, [new Sheet(card.css ?? "")], Object.assign(document.createElement("template"), { innerHTML: c.html }).content);
			const opens = "[data-open], [data-shortcut], [data-task]";
			for (const on of own.querySelectorAll(opens)) {
				on.setAttribute("role", "button");
				on.setAttribute("tabindex", "0");
			}
			const open = (e) => {
				const on = e.target instanceof Element ? e.target.closest(opens) : null;
				if (!on || e instanceof KeyboardEvent && e.key !== "Enter" && e.key !== " ") return;
				e.preventDefault();
				e.stopPropagation();
				const { open: page, shortcut, task, item } = on.dataset;
				const { plugin } = card;
				const opened = page !== void 0 ? nt.ui.go("page", {
					plugin,
					id: page,
					...item !== void 0 && { item }
				}) : shortcut !== void 0 ? nt.ui.go("shortcut", {
					plugin,
					id: shortcut,
					...item !== void 0 && { item }
				}) : nt.ui.open(task);
				const only = page === void 0 && shortcut === void 0;
				opened.catch((e) => only ? nt.ui.toast(e.message) : nt.ui.go("plugin", { id: plugin }));
			};
			own.addEventListener("click", open);
			own.addEventListener("keydown", open);
		}
	};
	customElements.define("nt-plugin-card", NtPluginCard);
	/** Markdown, a description say, as NextTodo shows it (\`nt.format.markdown\`): its \`text\`. Links open with
	* \`nt.ui.openUrl\`. With \`checkable\`, a box clicked ticks its item: the element takes the text so changed
	* and says so with a \`change\` event, \`detail.text\`, for the plugin to save. */
	var NtMarkdown = class extends HTMLElement {
		static observedAttributes = ["text"];
		#root;
		#asked = 0;
		/** The text what is shown was made of, its items' lines those of this text. */
		#shown = "";
		connectedCallback() {
			if (this.#root) return;
			this.#root = shadow(this);
			this.#root.addEventListener("click", (e) => {
				const at = e.target instanceof Element ? e.target : null;
				const link = at?.closest("a");
				if (link) {
					e.preventDefault();
					nt.ui.openUrl(link.getAttribute("href"));
					return;
				}
				const box = at?.closest(".box");
				const item = box?.closest("li.ck");
				if (!box || !item || !this.hasAttribute("checkable") || this.getAttribute("text") !== this.#shown) return;
				box.dataset.checked = String(item.classList.toggle("on"));
				this.#shown = toggleTick(this.#shown, Number(item.dataset.line));
				this.setAttribute("text", this.#shown);
				this.dispatchEvent(new CustomEvent("change", { detail: { text: this.#shown } }));
			});
			this.draw();
		}
		attributeChangedCallback() {
			this.draw();
		}
		async draw() {
			if (!this.#root) return;
			const asked = ++this.#asked;
			const text = this.getAttribute("text") ?? "";
			const html = await nt.format.markdown(text);
			if (asked !== this.#asked) return;
			this.#shown = text;
			this.#root.innerHTML = \`<style>
      :host { display: block; line-height: 1.65; overflow-wrap: anywhere; }
      \${COMMON}
      * { box-sizing: border-box; }
      .md > :first-child { margin-top: 0; } .md > :last-child { margin-bottom: 0; }
      :is(h1, h2, h3, h4, h5, h6) { margin: 12px 0 4px; font-size: inherit; font-weight: 600; }
      p { margin: 6px 0; }
      :is(ul, ol) { margin: 6px 0; padding-left: 20px; }
      a { color: var(--nt-primary); text-decoration: underline; cursor: pointer; }
      mark { padding: 1px 2px; border-radius: 3px; background: var(--nt-mark); color: inherit; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
      pre { overflow-x: auto; margin: 8px 0; padding: 10px 12px; border-radius: 10px; background: var(--nt-surface-container); }
      code { font: 13px ui-monospace, Menlo, monospace; background: var(--nt-surface-container); padding: 1px 5px; border-radius: 5px; }
      pre code { padding: 0; background: none; }
      hr { border: 0; border-top: .5px solid var(--nt-outline-variant); margin: 12px 0; }
      table { border-collapse: collapse; } :is(th, td) { border: .5px solid var(--nt-outline-variant); padding: 4px 8px; }
      blockquote { margin: 8px 0; padding: 2px 0 2px 12px; border-left: 3px solid var(--nt-primary-container); color: var(--nt-text-variant); }
      ul.contains-task-list { list-style: none; padding-left: 0; }
      li.ck { position: relative; padding-left: 28px; list-style: none; }
      li.ck > .ck-own { padding: 3px 0; }
      li.ck.on > .ck-own { text-decoration: line-through; }
      li > :is(ul, ol) { margin: 0; }
      .box { position: absolute; left: 0; top: 7px; width: 18px; height: 18px; border-radius: 5px; border: 1.8px solid var(--nt-outline); display: grid; place-items: center; color: transparent; }
      .box[data-checked="true"] { background: var(--nt-primary); border-color: var(--nt-primary); color: var(--nt-on-primary); }
      :host([checkable]) .box { cursor: pointer; }
      :host([checkable]) .box::before { content: ""; position: absolute; inset: -13px; }
      @media (pointer: fine) { :host([checkable]) .box::before { inset: 0; } }
    </style><div class="md">\${html}</div>\`;
		}
	};
	customElements.define("nt-markdown", NtMarkdown);
	/** \`nt-editor\`'s row without \`tools\`, as a description's. */
	const TOOLS = "check bullet number outdent indent bold mark strike italic underline | undo";
	/** NextTodo's buttons in the row: icon, name, name in English. */
	const OWN_TOOLS = {
		check: [
			"square-check",
			"清单",
			"Checklist"
		],
		bullet: [
			"list",
			"列表",
			"List"
		],
		number: [
			"list-ordered",
			"编号",
			"Numbered"
		],
		outdent: [
			"list-indent-decrease",
			"减少缩进",
			"Decrease indent"
		],
		indent: [
			"list-indent-increase",
			"增加缩进",
			"Increase indent"
		],
		bold: [
			"bold",
			"粗体",
			"Bold"
		],
		mark: [
			"highlighter",
			"高亮",
			"Highlight"
		],
		strike: [
			"strikethrough",
			"删除线",
			"Strikethrough"
		],
		italic: [
			"italic",
			"斜体",
			"Italic"
		],
		underline: [
			"underline",
			"下划线",
			"Underline"
		],
		undo: [
			"undo-2",
			"撤销",
			"Undo"
		]
	};
	/** The box a task's description is written in, as NextTodo's own is (ui/md-edit.ts): its \`value\`; \`insert\`, text
	* put in at the cursor as a step of undo; and below it the row of \`tools\`, NextTodo's buttons and the plugin's, of
	* which a \`tool\` event tells. */
	let NtEditor = (class NtEditor extends HTMLElement {
		static observedAttributes = [
			"value",
			"placeholder",
			"aria-label",
			"tools"
		];
		static #connected = ((_value) => (_staticBlock = () => ((() => {
			const refit = () => NtEditor.#connected.forEach((e) => fit(e.#box, e.#copy));
			addEventListener("message", (e) => {
				const { nt } = e.data;
				if (e.source === parent && (nt === "look" || nt === "fonts")) document.fonts.ready.then(refit);
			});
			document.fonts.addEventListener("loadingdone", refit);
		})(), this), _value))(/* @__PURE__ */ new Set());
		#root = shadow(this, { delegatesFocus: true });
		#box;
		#copy;
		#tools;
		#editing = null;
		#draw;
		#sideways = () => {};
		#undoable = false;
		#sized = new ResizeObserver(() => fit(this.#box, this.#copy));
		constructor() {
			super();
			this.#root.innerHTML = \`<style>
      \${COMMON}
      :host { display: block; background-color: var(--nt-group); border-radius: var(--nt-radius); box-shadow: var(--nt-card-edge); overflow: clip;
        -webkit-backdrop-filter: var(--nt-card-backdrop); backdrop-filter: var(--nt-card-backdrop); }
      .written { position: relative; }
      .box { display: block; width: 100%; margin: 0; border: 0; outline: none; resize: none; background: none;
        white-space: pre-wrap; overflow-wrap: break-word; font-kerning: none; font-variant-ligatures: none; text-spacing-trim: space-all; }
      /* What is written as it looks, under the box, and what an input method composes, over it: as NextTodo's (sheets.css). */
      .editor .box.look { position: absolute; inset: 0; pointer-events: none; }
      .look:not(:empty) + .box { position: relative; color: transparent; caret-color: var(--nt-text); }
      @supports (color: color-mix(in srgb, red, red)) { .look:not(:empty) + .box::selection { background: color-mix(in srgb, var(--nt-primary) 28%, transparent); } }
      .look-bold, .look-heading { -webkit-text-stroke: .025em; }
      .look-mark { border-radius: 3px; background: var(--nt-mark); }
      .look-strike, .look-done { text-decoration: line-through; }
      .look-underline, .look-link { text-decoration: underline; }
      .look-link { color: var(--nt-primary); }
      .look-quote { color: var(--nt-text-variant); }
      .look-code { border-radius: 3px; background: var(--nt-surface-container); }
      .editor .box.over, .look-composing { color: transparent; }
      .over > .look-composing { color: var(--nt-text); text-decoration: underline; }
      @supports (-webkit-touch-callout: none) { .over > .look-composing { text-decoration: none; } }
      @media (forced-colors: active) { .editor .box.look { display: none; } }
      /* A copy of the box, out of sight and as wide: measured in its stead, and put on the line with the cursor for
         that to be scrolled into sight above the row. Of no height of its own, which the box's measured rule has. */
      .editor .box.copy { position: absolute; top: 0; left: 0; height: 0; min-height: 0; visibility: hidden; pointer-events: none; scroll-margin-bottom: calc(var(--tool) + 1px); }
      .tools { display: flex; padding: 0 6px; border-top: .5px solid var(--nt-outline-variant); background-color: var(--nt-group); }
      .tools[hidden] { display: none; }
      :host(:focus-within) .tools { position: sticky; bottom: 0; }
      .row { flex: 1; min-width: 0; display: flex; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; --before: #000; --after: #000;
        -webkit-mask-image: linear-gradient(to right, var(--before), #000 28px calc(100% - 28px), var(--after)); mask-image: linear-gradient(to right, var(--before), #000 28px calc(100% - 28px), var(--after)); }
      .row::-webkit-scrollbar { display: none; }
      .row[data-before] { --before: transparent; }
      .row[data-after] { --after: transparent; }
      .row > * { flex: none; }
      .end { margin-left: auto; display: flex; align-items: center; gap: 4px; }
      button { display: grid; place-items: center; min-width: var(--tool); height: var(--tool); padding: 0; border: 0; background: none; font: inherit; cursor: pointer; }
      @media (pointer: fine) { .row .tool:not(.own) { min-width: 26px; } }
      .own { padding: 0 6px; }
      .own ::slotted(:not(nt-icon)) { padding-inline: 6px; }
      button:disabled { opacity: .38; cursor: default; }
      button:not(:disabled):active { background-color: var(--nt-press); }
      @media (hover: hover) { @supports (color: color-mix(in srgb, red, red)) { button:not(:disabled):hover { box-shadow: inset 0 0 0 100vmax color-mix(in srgb, currentColor 8%, transparent); } } }
      button:focus-visible { outline: 2px solid var(--nt-primary); outline-offset: -2px; }
    </style><div class="editor"><div class="written"><div class="box look" aria-hidden="true"></div><textarea class="box"></textarea><textarea class="box copy" tabindex="-1" aria-hidden="true"></textarea><div class="box look over" aria-hidden="true"></div></div><div class="tools"><div class="row"></div><span class="end"></span></div></div>\`;
			[this.#box, this.#copy] = this.#root.querySelectorAll("textarea");
			this.#tools = this.#root.querySelector(".tools");
			const [under, over] = this.#root.querySelectorAll(".look");
			this.#draw = showing(this.#box, under, over, nt.format.looks).draw;
			this.#box.addEventListener("input", () => {
				this.#draw();
				fit(this.#box, this.#copy);
				queueMicrotask(() => reveal(this.#box, this.#copy));
			});
			this.#box.addEventListener("change", () => this.dispatchEvent(new Event("change", { bubbles: true })));
			this.#tools.addEventListener("mousedown", (e) => e.preventDefault());
			this.#drawTools();
		}
		get value() {
			return this.#box.value;
		}
		/** A text of its own: undo starts again from it. */
		set value(text) {
			this.#box.value = text;
			this.#draw();
			if (this.#editing) this.#start();
			if (this.isConnected) fit(this.#box, this.#copy);
		}
		insert(text) {
			this.#editing.insert(text);
		}
		connectedCallback() {
			this.#start();
			this.#sideways = sideways(this.#root.querySelector(".row"));
			this.#sized.observe(this.#copy);
			NtEditor.#connected.add(this);
		}
		disconnectedCallback() {
			this.#editing.stop();
			this.#editing = null;
			this.#sideways();
			this.#sized.disconnect();
			NtEditor.#connected.delete(this);
		}
		attributeChangedCallback(name, _, value) {
			if (name === "value") this.value = value ?? "";
			else if (name === "placeholder") this.#box.placeholder = value ?? "";
			else if (name === "aria-label") aria(this.#box, "label", value);
			else this.#drawTools();
		}
		#start() {
			this.#editing?.stop();
			this.#editing = editing(this.#box, (can) => this.#canUndo(can), nt.format.toggle);
			this.#canUndo(false);
		}
		#canUndo(can) {
			this.#undoable = can;
			const undo = this.#tools.querySelector("[data-tool=undo]");
			if (undo) undo.disabled = !can;
		}
		#act(name) {
			const e = this.#editing;
			if (name === "check" || name === "bullet" || name === "number") e.list(name);
			else if (name === "outdent" || name === "indent") e.indent(name === "indent" ? 1 : -1);
			else if (isFormat(name)) e.format(name);
			else if (name === "undo") e.undo();
			else if (name === "done") {
				this.#box.blur();
				this.dispatchEvent(new Event("done"));
			} else this.dispatchEvent(new CustomEvent("tool", { detail: { name } }));
		}
		#drawTools() {
			const en = nt.context.language === "en";
			const button = (name) => {
				const b = document.createElement("button");
				b.type = "button";
				b.dataset.tool = name;
				const own = Object.hasOwn(OWN_TOOLS, name) ? OWN_TOOLS[name] : null;
				if (own) {
					b.className = "tool";
					b.innerHTML = svg(own[0], 20);
					const label = en ? own[2] : own[1];
					b.title = name === "undo" || isFormat(name) ? \`\${label} \${keysOf(name)}\` : label;
					aria(b, "label", label);
					b.disabled = name === "undo" && !this.#undoable;
				} else if (name === "done") {
					b.className = "done";
					b.textContent = en ? "Done" : "完成";
				} else {
					b.className = "tool own";
					const slot = document.createElement("slot");
					slot.name = name;
					slot.addEventListener("slotchange", () => {
						const label = slot.assignedElements()[0]?.getAttribute("aria-label") ?? null;
						b.title = label ?? "";
						aria(b, "label", label);
					});
					b.append(slot);
				}
				b.addEventListener("click", () => this.#act(name));
				return b;
			};
			const names = (part = "") => part.split(/\\s+/).filter(Boolean);
			const [left, right] = (this.getAttribute("tools") ?? TOOLS).split("|");
			this.#tools.querySelector(".row").replaceChildren(...names(left).map(button));
			this.#tools.querySelector(".end").replaceChildren(...names(right).map(button));
			this.#tools.hidden = !names(left).length && !names(right).length;
		}
	}, _staticBlock());
	customElements.define("nt-editor", NtEditor);
})();
`,Jr=`/* What a plugin's frame starts with (docs/design/plugins/theme.md): NextTodo's type and colours,
   through the public variables alone, and plain controls looking like NextTodo's. Before the plugin's own
   styles, which come later and win. */
:root {
  font: var(--nt-font-weight) var(--nt-font-size)/var(--nt-line-height) var(--nt-font);
  color: var(--nt-text);
  accent-color: var(--nt-primary);
  -webkit-font-smoothing: antialiased;
  -webkit-text-size-adjust: 100%;
}
body { margin: 0; }
/* As NextTodo's screens: a drag or a double click picks out no words; what is typed, and what <nt-markdown> shows,
   is text. A plugin makes more so with \`user-select: text\`. */
body { -webkit-user-select: none; user-select: none; cursor: default; }
:is(input, textarea, [contenteditable], nt-markdown) { -webkit-user-select: text; user-select: text; cursor: auto; }
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; scrollbar-width: none; }
*::-webkit-scrollbar { display: none; }
a { color: var(--nt-primary); }
/* Their colours, the fields' edges too, as NextTodo's main buttons and fields have them (look.ts). */
button {
  min-height: 40px; padding: 0 20px; border: 0; border-radius: var(--nt-radius-button); white-space: nowrap;
  font: inherit; font-size: 14px; font-weight: 600; cursor: pointer;
  /* As in NextTodo's own page (styles/base.css): older engines have it \`flex-start\`. */
  align-items: normal;
}
/* As NextTodo's buttons, shaded in their text's colour. No weightier than \`button\`: a plugin's own background for a
   button stays. */
@media (hover: hover) { @supports (color: color-mix(in srgb, red, red)) { button:where(:not(:disabled):hover) { background-image: linear-gradient(color-mix(in srgb, currentColor 8%, transparent) 0 0); } } }
:is(button, input, select, textarea):disabled { opacity: .45; cursor: default; }
input, select, textarea { min-height: 48px; padding: 0 14px; border-style: solid; font: inherit; color: var(--nt-text); }
textarea { padding: 10px 14px; }
/* No wider than what they are in, as they would be by their own width in a Chinese font (styles/base.css). */
input, textarea { min-width: 0; max-width: 100%; }
:is(input, select, textarea):focus { outline: none; border-color: var(--nt-primary); }
/* What the system draws, where the line round it doesn't show: a ring round it where the keyboard is. */
:is(select, input:where([type="checkbox"], [type="radio"], [type="range"])):focus-visible { outline: 2px solid var(--nt-primary); outline-offset: 2px; }
/* A number typed, without the browser's arrows squeezed against it: <nt-stepper> steps one. */
input[type="number"] { appearance: textfield; }
input[type="number"]::-webkit-inner-spin-button, input[type="number"]::-webkit-outer-spin-button { appearance: none; margin: 0; }
input[type="checkbox"], input[type="radio"] { min-height: 0; }
hr { border: 0; border-top: .5px solid var(--nt-outline-variant); }
`,Yr=e=>e.includes(`*`)?[`https:`,`wss:`]:e.flatMap(e=>[`https://${e}`,`wss://${e}`]);function Xr(e,t=[]){let n=Yr(e).join(` `);return[`default-src 'none'`,`script-src 'unsafe-inline'`,`style-src 'unsafe-inline'`,`connect-src ${n||`'none'`}`,`img-src data: blob: ${n}`.trim(),[`font-src data:`,...t].join(` `),`media-src data: blob: ${n}`.trim()].join(`; `)}var Zr=e=>e.replaceAll(`&`,`&amp;`).replaceAll(`"`,`&quot;`).replaceAll(`<`,`&lt;`);function Qr(e,{network:t,context:n,look:r,level:i}){let a={zone:Ke,context:n,look:r,faces:Vt,redirect:Ht,level:i,held:h===`harmony`};return`<!doctype html><meta http-equiv="Content-Security-Policy" content="${Zr(Xr(t,Vt.map(e=>e.url)))}"><style>${Jr.replaceAll(`</`,`<\\/`)}</style><script data-nt="${Zr(JSON.stringify(a))}">${Kr}<\/script><script>${qr}<\/script>`+e.replace(/^\s*<!doctype[^>]*>/i,``)}var $r={space:`16px`,"font-size":`16px`},ei=[`ready`,`waiting`,`paused`,`done`,`dropped`],ti=[`primary`,`error`,`warn`,`neutral`],ni=`<div class="large-title">A</div>
<div class="group-title">A</div>
<div class="group settings"><div class="row"><div class="row-inner">A</div></div><div class="row"><div class="row-inner">A</div></div></div><div class="group"></div>
<div class="group-note">A</div><span class="muted">A</span>
<button class="filled-btn">A</button><button class="tonal-btn">A</button>
<div class="field"><input></div>
<button class="select">A</button>
<div class="seg" style="--n: 2; --i: 0"><button data-state="checked">A</button><button>A</button></div>
<button class="switch"><span></span></button><button class="switch" data-state="checked"><span data-state="checked"></span></button>
<button class="chip">A</button><button class="chip on">A</button>
${ei.map(e=>`<button class="check ${e}"><svg class="lucide" stroke-width="2.6"></svg></button>`).join(``)}
<div class="group"><div class="row task done"><div class="row-inner"><span class="task-title">A</span></div></div></div>
<div class="group tasks"><div class="row task"><div class="row-inner">A</div></div><div class="row task pressed"><div class="row-inner">A</div></div></div>
${ti.map(e=>`<span class="m-tag badge-${e}">A</span>`).join(``)}
<svg class="lucide" stroke-width="1.8"></svg>
<div class="group writing"><textarea class="md-edit"></textarea><div class="md-tools"><button class="icon-btn">A</button><button class="text-btn">A</button></div></div>`,ri={"border-radius":`border-top-left-radius`,"border-width":`border-top-width`,"border-style":`border-top-style`,"border-color":`border-top-color`,padding:`padding-top`},ii=[`width`,`height`,`border-radius`,`border-width`,`border-style`,`border-color`,`background-color`,`background-image`,`box-shadow`],ai=[`border-top-width`,`border-right-width`,`border-bottom-width`,`border-left-width`,`border-top-color`,`border-right-color`,`border-bottom-color`,`border-left-color`,`border-top-left-radius`,`border-top-right-radius`,`border-bottom-right-radius`,`border-bottom-left-radius`,`background-color`],Q=[`transition-property`,`transition-duration`,`transition-timing-function`,`transition-delay`],oi=[[`.label`,`.group-title`,[`font-size`,`font-weight`,`letter-spacing`,`text-transform`,`color`,`margin-top`,`margin-bottom`]],[`.note`,`.group-note`,[`font-size`,`line-height`,`color`,`margin-top`]],[`.apart`,`.group + .group`,[`margin-top`]],[`.filled`,`.filled-btn`,[`background-color`,`color`,`box-shadow`]],[`.tonal`,`.tonal-btn`,[`background-color`,`color`,`box-shadow`]],[`.press`,`.filled-btn`,Q],[`.seg`,`.seg`,[`border-radius`,`background-color`,`padding`]],[`.seg button`,`.seg button:not([data-state])`,[`border-radius`,`min-height`,`font-weight`,`color`,...Q]],[`.seg::before`,`.seg::before`,[`top`,`bottom`,`left`,`border-radius`,`background-color`,`background-image`,`background-size`,`background-position`,`background-repeat`,`box-shadow`,...Q]],[`.seg .on`,`.seg button[data-state]`,[`color`]],[`.switch`,`.switch:not([data-state])`,[...ii,...Q]],[`.switch.on`,`.switch[data-state]`,[...ii,...Q]],[`.thumb`,`.switch:not([data-state]) span`,[`top`,`left`,...ii,`transform`,...Q]],[`.on .thumb`,`.switch[data-state] span`,[`top`,`left`,...ii,`transform`,...Q]],[`.chip`,`.chip:not(.on)`,[`min-height`,`padding-left`,`padding-right`,`border-radius`,`border-width`,`border-style`,`border-color`,`background-color`,`color`,`font-size`,`font-weight`,...Q]],[`.chip.on`,`.chip.on`,[`border-color`,`background-color`,`color`]],...ei.flatMap(e=>[[`.check.${e}`,`.check.${e}`,[...ii,`color`]],[`.check.${e} svg`,`.check.${e} svg`,[`transform`,`stroke-width`]]]),[`[role=combobox]`,`.select`,ai],[`:host(nt-task)`,`.row.task > .row-inner`,[`min-height`,`padding-top`,`padding-bottom`]],[`.done ~ .title, .dropped ~ .title`,`.task.done .task-title`,[`color`,`text-decoration-line`,`text-decoration-color`]],[`.badge`,`.m-tag`,[`min-height`,`padding-left`,`padding-right`,`border-radius`,`font-size`,`font-weight`]],[`li.ck.on > .ck-own, .box::placeholder, .look-sign, .look-done`,`.muted`,[`color`]],[`.editor .box`,`.md-edit`,[`font-family`,`font-size`,`font-weight`,`line-height`,`letter-spacing`,`color`,`padding-top`,`padding-right`,`padding-bottom`,`padding-left`,`min-height`]],[`.editor .tool`,`.md-tools .icon-btn`,[`border-radius`,`color`,...Q]],[`.editor .done`,`.md-tools .text-btn`,[`padding-left`,`padding-right`,`border-radius`,`color`,`font-size`,`font-weight`,...Q]],[`.editor .own`,`.md-tools .text-btn`,[`font-size`,`font-weight`]],...ti.flatMap(e=>[[`.badge.${e}`,`.m-tag.badge-${e}`,[`color`,`background-color`]],[`.badge.${e}::before`,`.m-tag.badge-${e}::before`,[`content`,`background-color`,`opacity`,`box-shadow`]]])],si=e=>e===`page`||e===`view`;function ci(e,t){let n=getComputedStyle(document.documentElement),r=lt(),i={};for(let[e,t]of Object.entries(un))i[`--nt-${e}`]=n.getPropertyValue(t).trim();for(let[e,t]of Object.entries($r))i[`--nt-${e}`]=t;let a=document.createElement(`div`);a.inert=!0,a.style.cssText=`position: fixed; top: 0; left: 0; width: 400px; visibility: hidden; pointer-events: none`,a.innerHTML=ni,document.body.append(a);let o=e=>a.querySelector(e),s=e=>{let[,t,n]=/^(.+?)(::.+)?$/.exec(e);return getComputedStyle(o(t),n)},c=s(`.group`),l=s(`.large-title`),u=e=>o(e).getBoundingClientRect().left-o(`.group`).getBoundingClientRect().left;Object.assign(i,{"--nt-radius":c.borderTopLeftRadius,"--nt-card-edge":c.boxShadow,"--nt-card-margin":c.marginLeft,"--nt-separator-inset":s(`.row + .row::before`).left,"--nt-radius-small":s(`.field input`).borderTopLeftRadius,"--nt-radius-button":s(`.filled-btn`).borderTopLeftRadius,"--nt-title-font":l.fontFamily,"--nt-title-weight":l.fontWeight,"--nt-title-tracking":l.letterSpacing===`normal`?`normal`:`${Number((parseFloat(l.letterSpacing)/parseFloat(l.fontSize)).toFixed(4))}em`,"--nt-icon-stroke":s(`svg.lucide[stroke-width='1.8']`).strokeWidth,"--nt-card-backdrop":si(e)&&li()&&(c.getPropertyValue(`backdrop-filter`)||c.getPropertyValue(`-webkit-backdrop-filter`))||`none`});let d=(e,t,n)=>{let r=s(t);return`${e} { ${n.map(e=>`${e}: ${r.getPropertyValue(ri[e]??e)};`).join(` `)} }`},f=oi.map(e=>d(...e)),p=[d(`:where(button)`,`.filled-btn`,[`background-color`,`color`]),d(`:where(input, select, textarea)`,`.field input`,ai)],m=s(`.field input`).getPropertyValue(`--field-ring`).trim();if(m&&(p.push(`:where(input:not([type="checkbox"], [type="radio"], [type="range"]):focus, textarea:focus) { box-shadow: inset ${m} var(--nt-primary); }`),f.push(`[role=combobox]:focus-visible { box-shadow: inset ${m} var(--nt-primary); }`)),f.push(`.label { padding-inline: ${u(`.group-title`)}px; }`,`.note { padding-inline: ${u(`.group-note`)}px; }`),f.push(`.seg::before { width: calc((100% - 2 * ${s(`.seg::before`).left}) / var(--n)); }`),f.push(`.editor { --tool: ${s(`.md-tools .icon-btn`).height}; }`),document.documentElement.dataset.rows===`cards`){let[e,t]=[s(`.tasks .row-inner`),s(`.tasks .row::after`)],n=parseFloat(e.borderTopWidth),r=[e.boxShadow,t.boxShadow].filter(e=>e!==`none`).join(`, `)||`none`;f.push(`.card.tasks { display: grid; grid-template-columns: minmax(0, 1fr); gap: ${2*n}px; padding-block: ${n}px; overflow: visible; border-radius: 0; background: none; box-shadow: none; }`,`.card.tasks ::slotted(nt-task) { min-height: max(44px, calc(${e.minHeight} - ${2*n}px)); padding-block: ${e.paddingTop}; border-radius: ${t.borderTopLeftRadius}; background-color: ${e.backgroundColor}; box-shadow: ${r}; }`,`.card.tasks ::slotted(nt-task:active) { background-color: ${s(`.tasks .pressed > .row-inner`).backgroundColor}; }`)}let[h,g]=[n.getPropertyValue(`--swell`).trim(),n.getPropertyValue(`--swell-wide`).trim()];h&&f.push(`:is(.switch, .editor .tool):not(:disabled):active { scale: ${h}; }`,`.press:not(:disabled):active { scale: ${g}; }`),a.remove();let _=``;if(e===`panel`&&t){let e=getComputedStyle(t),n=e.getPropertyValue(`--panel-x`).trim();_=`${e.getPropertyValue(`--panel-y`).trim()} ${n}`,i[`--nt-card-margin`]=parseFloat(i[`--nt-card-margin`])?`0px`:`-${n}`}return{dark:r,theme:nn(),controls:at(),motion:Rt(),variables:i,parts:f.join(`
`),plain:p.join(`
`),room:_}}function li(){let e=getComputedStyle(document.documentElement).getPropertyValue(`--card-glass`).trim(),t=getComputedStyle(document.body);if(!e||e===`none`||t.backgroundImage===`none`&&t.backgroundColor===`rgba(0, 0, 0, 0)`)return null;let n={};for(let[,e]of t.backgroundImage.matchAll(/url\("?([^")]*)"?\)/g)){let t=ln(e);if(!t)return null;n[e]=t}return{css:t,pictures:n}}function ui(e){let t=li();if(!t)return null;let{css:n,pictures:r}=t,i=document.documentElement,[a,o,s]=[i.getBoundingClientRect(),e.getBoundingClientRect(),(e.closest(`.screen`)??i).getBoundingClientRect()];return{image:n.backgroundImage,color:n.backgroundColor,size:n.backgroundSize,position:n.backgroundPosition,repeat:n.backgroundRepeat,x:o.left-s.left,y:o.top-a.top,width:a.width,height:a.height,pictures:r}}var di=e(o(),1),$=r();function fi(){let[e,t]=(0,W.useState)(null),n=(0,W.useRef)(!1);return[e,e=>n.current?Promise.resolve(null):(n.current=!0,new Promise(r=>t(e(e=>{n.current=!1,t(null),r(e)}))))]}function pi({panel:e,reached:t}){switch(e.kind){case`task`:return(0,$.jsx)(d,{only:t&&(e=>t(e.folder_id)),onPick:t=>e.done(t.id),onClose:()=>e.done(null)});case`folder`:return(0,$.jsx)(N,{mode:`plugin`,only:t,onPick:e.done,onClose:()=>e.done(null)});case`date`:return(0,$.jsx)(Se,{value:e.value,onPick:e.done,onClose:()=>e.done(null)});case`look`:return(0,$.jsx)(St,{name:e.name,look:e.look,onSave:e.done,onClose:()=>e.done(null)});case`choice`:return(0,$.jsx)(mi,{...e});case`time`:return(0,$.jsx)(hi,{...e})}}function mi({items:e,value:t,at:n,frame:r,done:a}){let o=(0,W.useContext)(De),[s,c]=(0,W.useState)(!0),u=(0,W.useRef)(null);return _t(`dialog`,s?()=>c(!1):null),(0,$.jsxs)(l,{open:s,value:t??``,onValueChange:e=>u.current=e,onOpenChange:c,children:[(0,di.createPortal)((0,$.jsx)(i,{className:`choose-at`,tabIndex:-1,"aria-hidden":!0,style:{left:n.x,top:n.y,width:n.width,height:n.height}}),o??document.body),(0,$.jsx)(rn,{items:e,align:`start`,onCloseAutoFocus:e=>{e.preventDefault(),r.focus(),a(u.current)}})]})}function hi({value:e,optional:n,at:r,frame:i,done:a}){let o=(0,W.useContext)(De),[s,c]=(0,W.useState)(!0),[l,u]=(0,W.useState)(e||Ne(new Date));return(0,$.jsx)(dt,{value:l,extra:e,optional:n,open:s,onOpenChange:c,onChange:u,onCloseAutoFocus:t=>{t.preventDefault(),i.focus(),a(l===e?null:l)},children:(0,di.createPortal)((0,$.jsx)(t,{className:`choose-at`,"aria-hidden":!0,style:{left:r.x,top:r.y,width:r.width,height:r.height}}),o??document.body)})}function gi(e,{place:t,id:n}){return t===`settings`?e.settings:t===`background`?e.background:({page:e.pages,view:e.views,panel:e.panels,menu:e.menus,dialog:e.dialogs,shortcut:e.shortcuts}[t]??[]).find(e=>e.id===n).file}var _i=3e4,vi=[`forbidden`,`invalid`,`not_found`,`conflict`];function yi(e,{place:t,id:n},r,i,a){let{user:o}=p(),s=A(),c=ve(),l=an(),u=wt(),d=Fe(),[f]=nt(`left`),[m]=nt(`right`),h=e=>e===`copy`||e===`more`||a?e:null,g={left:h(f),right:h(m)};return{plugin:e,place:t,...n&&{id:n},...r,...i!==void 0&&{args:i},user:o.id,language:ae,theme:{base:c,controls:l,motion:u,dark:d},layout:s?`wide`:`narrow`,can:H,swipe:g}}var bi=-1,xi=[`down`,`move`,`up`,`cancel`],Si=20,Ci=e=>e===null?null:typeof e==`string`?[...e.slice(0,200)].slice(0,100).join(``):void 0;function wi(e){let t=jt(e.plugin),[n,r]=(0,W.useState)(0),i=e.plugin.package,a=`${i.file} ${i.generation} ${e.plugin.scope?.join(` `)}`;return(0,$.jsx)(Ti,{...e,served:t,onStuck:()=>r(e=>e+1)},`${t?.address} ${t?.version} ${n} ${a}`)}function Ti({plugin:e,at:t,on:n={},openedAt:r,args:i,onClose:a,fit:o,height:l,onLevels:d,onError:f,served:m,onStuck:h}){let g=p(),{files:_,user:v,store:y}=g,{board:b,all:x}=We(),{snack:te,confirm:re}=et(),ie=Re(),[,ae]=s(),{select:oe}=He(),S=e.package,C=S.manifest,w=(0,W.useRef)(null),[ue,fe]=(0,W.useState)(null),[pe,he]=(0,W.useState)(l?.first??0),ge=(0,W.useEffectEvent)(e=>{he(e),l?.set(e)}),[_e,ve]=(0,W.useState)([]),ye=yi(e.id,t,n,i,!!C.permissions?.includes(`write`)),be=Te(),xe=(0,W.useContext)(de),T=(0,W.useEffectEvent)(()=>{if(!g.signedIn()||cn())return!1;let{all:t,board:n}=y.getView(),r=t.plugins.find(t=>t.id===e.id);return!!r&&Tt(n,r)&&r.package?.file===S.file&&r.package.generation===S.generation&&r.scope?.join(` `)===e.scope?.join(` `)}),Se=t=>t===`read`?Zt(e):!!C.permissions?.includes(t),we=()=>{if(t.place===`background`||document.activeElement!==w.current||!(`userActivation`in navigator&&navigator.userActivation.isActive))throw new G(`forbidden`,B(`只能在用户正操作插件时使用`))},Ee=(0,W.useRef)({on:!1,lock:null,asked:0});(0,W.useEffect)(()=>{let e=Ee.current,t=()=>e.on&&document.visibilityState===`visible`&&!(e.lock&&!e.lock.released)&&Yn(e).catch(e=>console.warn(`the screen not kept on again`,e));return document.addEventListener(`visibilitychange`,t),()=>{document.removeEventListener(`visibilitychange`,t),e.on=!1,e.lock?.release()}},[]);let De=(0,W.useId)();(0,W.useEffect)(()=>Jt(De,e.id),[De,e.id]);let[ke,Ae]=fi(),[Me,Ne]=(0,W.useState)(null),Pe=(0,W.useRef)(0),Fe=(0,W.useEffectEvent)(e=>f(e)),Ie=(0,W.useEffectEvent)(()=>ye),Le=(0,W.useEffectEvent)(()=>ci(t.place,w.current?.parentElement??void 0)),Be=(0,W.useEffectEvent)(async()=>{let n=gi(C,t),r=m?await Dt(m,n):(await me(_,S.file)).get(n);if(!r)throw Error(B(`插件包中缺少 {{file}}`,{file:n}));return Qr(new TextDecoder().decode(r),{network:C.network??[],context:Ie(),look:Le(),level:ze(e.id)})});(0,W.useEffect)(()=>{let e=!0;return Be().then(t=>e&&fe(t),t=>e&&Fe(L(B(`读取插件包`),t))),()=>void(e=!1)},[S.file,t.place,t.id]);let Ve=!!a,Ue=ue!==null;(0,W.useEffect)(()=>{Ve&&Ue&&w.current.focus({preventScroll:!0})},[Ve,Ue]);let E=(0,W.useRef)(null),D=(t,n,r,i=!1)=>{if(n.aborted)throw n.reason;try{let n=y.commit(t,e.id,r&&r===E.current?r.id:void 0);return Ce(v.id,n.effects),n}catch(e){throw e instanceof Et?e.code===`cycle`&&i?new G(`invalid`,B(`添加该依赖将形成循环`)):new G(vi.includes(e.code)?e.code:`invalid`,e.message):e}},Ke=async(t,n,r)=>{if(n.aborted)throw n.reason;let i={id:c(),ops:t,...ut(new Date),plugin:e.id,...r&&r===E.current&&{run:r.id}};return Y(B(`提交改动`),je(`POST`,`/mutations`,i,void 0,{user:v.id}))},Je=Kt(),Ye=(0,W.useRef)(0),Xe=e=>{if(xt||Je(),ce&&!st(new URL(e,location.origin).searchParams))return void qe(e);let t=Qe();Ye.current=t.state.opened,ae(e,t)},$e=(0,W.useEffectEvent)(async(n,r,i)=>{if(!Object.hasOwn(Gr,n))throw new G(`unsupported`,B(`这台设备上的 NextTodo 尚不支持 {{call}}`,{call:n}));let o=E.current;return Gr[n]({plugin:e,k:S,m:C,at:t,user:v,files:_,store:y,board:b,all:x,context:ye,taskActions:be,signal:i,may:Se,tapped:we,opening:Xe,ask:Ae,snack:te,confirm:re,undo:ie,navigate:ae,select:oe,onClose:a,frame:w.current,awake:Ee.current,live:()=>T(),writing(){if(o&&!o.changes)throw new G(`forbidden`,B(`只读的动作运行时不能修改数据`))},commit:(e,t)=>D(e,i,o,t),online:e=>Ke(e,i,o),swiped:e=>Ne({...e,n:++Pe.current})},r)}),O=e=>w.current?.contentWindow?.postMessage(e,`*`),nt=(0,W.useEffectEvent)(()=>{let e=w.current;e&&si(t.place)&&O({nt:`backdrop`,backdrop:ui(e)})}),rt=(e=1)=>{for(let t=0;t<e;t++)O({nt:`back`})};_t(`page`,(t.place===`page`||t.place===`view`)&&_e.length?rt:null);let it=(0,W.useEffectEvent)(e=>d?.(e.length?{titles:e,back:rt}:null));(0,W.useEffect)(()=>(it(_e),()=>it([])),[_e]);let[k,at]=(0,W.useState)(!1),ot=(0,W.useEffectEvent)(()=>Ge(e.id)),lt=(0,W.useEffectEvent)(()=>{O({nt:`event`,event:`context`,value:Ie()}),O({nt:`look`,look:Le()}),nt(),tt().length&&O({nt:`fonts`,fonts:tt()}),at(!0)}),A=(0,W.useRef)({next:0,answering:new Map,stopped:!1}),dt=(0,W.useEffectEvent)(()=>h()),ft=(0,W.useEffectEvent)(()=>k&&!A.current.answering.size&&!A.current.stopped&&T()),pt=(0,W.useEffectEvent)((e,t)=>O({nt:`event`,...e,id:t})),mt=(0,W.useRef)(void 0),j=(0,W.useEffectEvent)(()=>{if(t.place===`background`&&ft()){for(let t of Ct(v.id,e.id,S.generation))O({nt:`event`,event:`notification`,value:{id:t.id,action:t.action}});mt.current?.next()}});(0,W.useEffect)(()=>{mt.current=bt(v.id,e.id,ft,pt),j();let t=[ee(v.id,j),u(v.id,j)];return()=>t.forEach(e=>e())},[k,v.id,e.id]);let ht=t.place===`background`&&!!C.agent?.actions.length,[gt]=(0,W.useState)(()=>C.agent?.actions??[]);(0,W.useEffect)(()=>{if(!ht||!k)return;let{answering:t}=A.current,[n,r]=[Promise.resolve(),!1],i=se({plugin:e.id,actions:gt,run(e,i,o){let s=n.then(()=>new Promise(n=>{if(r||!T())return n({error:B(`插件的后台停止了运行`)});let s=A.current.next++,c={id:o,changes:e.changes??!0},l=e=>{clearTimeout(u),t.delete(s),E.current===c&&(E.current=null),n(e)},u=setTimeout(()=>{A.current.stopped=!0,l({error:B(`插件没有在 30 秒内回答`)}),a(),dt()},_i);t.set(s,{run:c,answered:l}),O({nt:`run`,id:s,action:e.id,args:i})}));return n=s.then(()=>void 0),s}}),a=()=>{if(!r){r=!0,i();for(let{answered:e}of t.values())e({error:B(`插件的后台停止了运行`)})}};return a},[ht,k,e.id,gt]),(0,W.useEffect)(()=>{let e=new AbortController,t=t=>{if(!w.current||t.source!==w.current.contentWindow||!T())return;let n=t.data;if(n?.nt===`error`)return Fe(String(n.message));if(n?.nt===`active`)return`userActivation`in navigator&&navigator.userActivation.isActive&&tn();if(n?.nt===`height`)return Number.isFinite(n.px)&&ge(Math.max(0,n.px));if(n?.nt===`levels`){let e=Array.isArray(n.titles)?Array.from(n.titles.slice(0,Si),Ci):[void 0];e.every(e=>e!==void 0)&&ve(e)}else{if(n?.nt===`escape`)return T()&&document.activeElement===w.current&&w.current.dispatchEvent(new KeyboardEvent(`keydown`,{key:`Escape`,bubbles:!0,cancelable:!0}));if(n?.nt===`swipe`){let e={bubbles:!0,pointerId:bi,pointerType:`touch`,isPrimary:!0,clientX:n.dx,buttons:+(n.how===`down`||n.how===`move`)};return Number.isFinite(n.dx)&&xi.includes(n.how)&&w.current.dispatchEvent(new PointerEvent(`pointer${n.how}`,e))}if(n?.nt===`ready`)return lt();if(n?.nt===`sounded`)return ot();if(n?.nt===`running`){let e=A.current.answering.get(n.id);e&&(E.current=e.run)}else{if(n?.nt===`heard`)return mt.current?.heard(n.id,typeof n.error==`string`?n.error.slice(0,200):void 0);if(n?.nt===`ran`){let e=A.current.answering.get(n.id);return e?(e.answered(n),j()):void 0}n?.nt===`call`&&typeof n.id==`number`&&$e(String(n.call),Array.isArray(n.args)?n.args:[],e.signal).then(e=>T()&&O({nt:`reply`,id:n.id,ok:e}),t=>{if(!e.signal.aborted&&T()){if(!(t instanceof G))throw t;O({nt:`reply`,id:n.id,error:{code:t.code,message:t.message}})}})}}};return addEventListener(`message`,t),()=>{removeEventListener(`message`,t),e.abort()}},[]);let M=JSON.stringify(ye),[vt,yt]=(0,W.useState)(r??0);r&&r>vt&&yt(r);let St=(0,W.useRef)(void 0);(0,W.useEffect)(()=>{(M!==St.current||vt!==Ye.current)&&(St.current=M,O({nt:`event`,event:`context`,value:JSON.parse(M)}))},[M,vt]);let wt=le(e.id);(0,W.useEffect)(()=>O({nt:`loud`,level:wt}),[wt]),(0,W.useEffect)(()=>At(()=>{O({nt:`look`,look:Le()}),nt()}),[]),(0,W.useEffect)(()=>{if(!si(t.place))return;let e=new ResizeObserver(()=>nt());for(let t of[w.current,document.documentElement,document.querySelector(`.sidebar`)])t&&e.observe(t);return()=>e.disconnect()},[t.place]),(0,W.useEffect)(()=>Ft(()=>O({nt:`fonts`,fonts:tt()})),[]);let N=Se(`read`),P=N&&!e.scope,Ot=(0,W.useEffectEvent)(e=>{if(T())for(let[t,n]of e)O({nt:`event`,event:t,value:n})});(0,W.useEffect)(()=>{if(P)return ne(y,v.id,Ot)},[P,y,v.id]);let kt=JSON.stringify(Pt(Ze(b,`next`))),jt=JSON.stringify(Pt(Ze(b,`calendar`))),F=(0,W.useRef)({next:kt,calendar:jt}),Mt=(0,W.useEffectEvent)(e=>{P&&T()&&O({nt:`event`,event:`filter`,value:{page:e,filter:Pt(Oe(y.getView().board,e))}})});(0,W.useEffect)(()=>{let e={next:kt,calendar:jt};for(let t of[`next`,`calendar`])e[t]!==F.current[t]&&Mt(t);F.current=e},[kt,jt]);let Nt=(0,W.useEffectEvent)((t,n,r)=>{if(!T())return;let i=t.filter(e=>e.plugin===null);Ut(i.map(e=>e.effects),n,r,v.id,e.id).forEach((e,t)=>{let n=i[t],r={...e,by:n.user===v.id?n.actor!==null&&n.actor!==`AI 整理`?`agent`:`user`:`member`};(r.tasks.length||r.folders.length)&&O({nt:`event`,event:`changed`,value:r})})});(0,W.useEffect)(()=>{if(P)return y.hear(Nt)},[P,y]);let R=(0,W.useRef)(void 0);(0,W.useEffect)(()=>{if(t.place===`background`)return;if(N&&!e.scope){O({nt:`event`,event:`data`,value:void 0});return}let n=I(x,b.me,e.id,N,e.scope),r=new $t(x,b.now,b.me),i=[...[x.plugin_data,x.plugin_cards].flatMap(t=>t.filter(t=>t.plugin===e.id)),...[n.folders,n.tasks,n.tasks.map(e=>r.status(e)),n.completions,n.dependencies,n.attachments,n.shares,n.people].flat(),...N?[x.prefs,...x.plugins]:[]],a=R.current;R.current=i,(!a||i.length!==a.length||i.some((e,t)=>e!==a[t]))&&O({nt:`event`,event:`data`,value:void 0})},[t.place,N,x,b,e.id,e.scope]);let It=e.scope&&ct(x,b.me,e),Lt=Me&&b.task(Me.task);return(0,$.jsxs)($.Fragment,{children:[(0,$.jsx)(`iframe`,{ref:w,className:`plugin-frame`,style:{...o&&{height:pe},...ue===null&&{visibility:`hidden`}},sandbox:`allow-scripts`,srcDoc:ue??void 0,title:z(C.name)}),ke&&(ke.kind===`dialog`?(0,$.jsx)(Ei,{plugin:e,on:n,...ke}):(0,$.jsx)(pi,{panel:ke,reached:It})),Me&&Lt&&xe?.({...Me,task:Lt,actions:be})]})}function Ei({plugin:e,on:t,id:n,title:r,args:i,done:a}){let[o,s]=(0,W.useState)(null);return(0,$.jsx)(Je,{title:Bt(r,o).at(-1),onClose:()=>a(null),onBack:o?()=>o.back():void 0,children:(0,$.jsx)(Di,{plugin:e,at:{place:`dialog`,id:n},on:t,args:i,onClose:e=>a(e??null),fit:!0,onLevels:s})})}function Di(e){let[t,n]=(0,W.useState)(!1),[r,i]=(0,W.useState)(0),a=kt(e.plugin.id),o=e.plugin.package;return t?(0,$.jsxs)(`div`,{className:`plugin-failed`,children:[(0,$.jsx)(`span`,{children:B(`插件出错`)}),(0,$.jsxs)(`div`,{className:`plugin-failed-actions`,children:[(0,$.jsx)(`button`,{className:`text-btn`,onClick:()=>{n(!1),i(e=>e+1)},children:B(`重试`)}),(0,$.jsx)(`button`,{className:`text-btn`,onClick:()=>a(!1),children:B(`在这台设备上停用`)})]})]}):(0,$.jsx)(wi,{...e,onError:()=>n(!0)},`${r} ${o.file} ${o.generation}`)}export{wi as n,Di as t};