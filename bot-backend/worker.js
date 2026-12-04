// CNC Helper Telegram bot — webhook backend
// Runtime: Cloudflare Workers + KV. Secrets: BOT_TOKEN, WEBHOOK_SECRET.
// KV binding: BOT_STATE.
const API = () => `https://api.telegram.org/bot${BOT_TOKEN()}/`;
const BOT_TOKEN = () => globalThis.BOT_TOKEN || "";
const OPS = {
  Z:"Верх детали", X:"Бок детали X", Y:"Бок детали Y", D:"Отверстие",
  "D-":"Бобышка", M4X:"Паз по X", M4Y:"Паз по Y", M5X:"Выступ по X", M5Y:"Выступ по Y"
};
const MACHINES = {hexagon:"Hexagon",renishaw:"Renishaw",haas:"Haas"};
const CYCLES = {hexagon:"G65 P9103",renishaw:"G65 P9901",haas:"G65 P9995"};
const PROBES = {20:["hexagon"],28:["hexagon","renishaw"],30:["haas"],50:["haas"]};
const dot=n=>String(Number(Number(n).toFixed(4)))+(String(Number(Number(n).toFixed(4))).includes(".")?"":".");
const num=v=>{if(v===null||v===undefined||String(v).trim()===""||String(v).trim()==="-")return null;const n=Number(String(v).trim().replace(/[−–—]/g,"-").replace(",", "."));return Number.isFinite(n)?n:null;};
const isCycle=o=>/^M[45][XY]$/.test(o), isDiam=o=>o==="D"||o==="D-";
const needValue=(m,o)=>!(m==="renishaw"&&["Z","X","Y"].includes(o));
// В одиночном режиме для X/Y значение вводится на всех станках; знак задаёт сторону касания.
const needSingleValue=(m,o)=>needValue(m,o)||["X","Y"].includes(o);
const needDepth=o=>o==="D-"||/^M5[XY]$/.test(o);
const needDir=(m,o)=>m==="renishaw"?["X","Y"].includes(o):m==="haas"?["Z","X","Y"].includes(o):["X","Y"].includes(o);
const fixedNeg=(m,o)=>m!=="renishaw"&&o==="Z";
const wNumOf=w=>{const m=/^G154P(\d+)$/.exec(w);return m?"154."+("0"+m[1]).slice(-2):({"G54":"1","G55":"2","G56":"3","G57":"4","G58":"5","G59":"6"}[w]||"1");};
const haasW=w=>/^154\./.test(String(w))?String(w):(53+Number(w))+".";
function renLine(op,w,neg,d,depth){const s="S"+(53+Number(w))+".";if(op==="Z")return "G65P9901M1.A-3."+s+";";if(op==="X")return "G65P9901M1.A"+(neg?"-":"")+"1."+s+";";if(op==="Y")return "G65P9901M1.A"+(neg?"-":"")+"2."+s+";";if(op==="D")return "G65P9901M2.D"+dot(d)+s+";";if(op==="D-")return "G65P9901M3.D"+dot(d)+"W-"+dot(depth)+s+";";if(op==="M4X")return "G65P9901M4.A1.D"+dot(d)+s+";";if(op==="M4Y")return "G65P9901M4.A2.D"+dot(d)+s+";";if(op==="M5X")return "G65P9901M5.A1.D"+dot(d)+"W-"+dot(depth)+s+";";if(op==="M5Y")return "G65P9901M5.A2.D"+dot(d)+"W-"+dot(depth)+s+";";return "";}
function haasLine(op,w,val,depth){const p="G65 P9995 W"+haasW(w)+" ";if(op==="Z")return p+"A20. H"+dot(val);if(op==="X")return p+"A20. D"+dot(val);if(op==="Y")return p+"A20. E"+dot(val);if(op==="D")return p+"A10. D"+dot(val)+" E0. H0.";if(op==="D-")return p+"A11. D"+dot(val)+" E"+dot(-Math.abs(depth))+" H0. I0.";if(op==="M4X")return p+"A15. D"+dot(val)+" E0.";if(op==="M4Y")return p+"A17. D"+dot(val)+" E0.";if(op==="M5X")return p+"A14. D"+dot(val)+" E0. H"+dot(-Math.abs(depth));if(op==="M5Y")return p+"A16. D"+dot(val)+" H"+dot(-Math.abs(depth))+" E0.";return "";}
function hexTokens(op,n,d){if(op==="D")return ["D"+Math.abs(n)];if(op==="D-")return ["D"+(-Math.abs(n)),"Z"+(-Math.abs(d))];return [op+n];}
function hexCycleLine(op,w,size,depth){const axis=op.slice(-1),boss=op.startsWith("M5");return "G65 P9103 A91 D"+(boss?"-":"")+dot(Math.abs(size))+" W"+Number(w)+". "+axis+"1."+(boss?" Z-"+dot(Math.abs(depth)):"")+";";}
function singleCode(m,o,w,val,neg,depth){const diam=isDiam(o),cycle=isCycle(o);if(m==="haas")return haasLine(o,w,(diam||cycle)?Math.abs(val):val,depth)+";";if(m==="renishaw")return renLine(o,w,neg,Math.abs(val),depth);if(cycle)return hexCycleLine(o,w,Math.abs(val),depth);return "G65 P9103 A91 W"+w+" "+hexTokens(o,val,depth).join(" ")+";";}
function validWcs(m,w){return /^G5[4-9]$/.test(w)||(m==="haas"&&/^G154P([1-9]|[1-9]\d)$/.test(w));}
function validate(m,o,p){if(needValue(m,o)){const v=num(p.val);if(v===null)return isDiam(o)?"Укажите диаметр":"Укажите число";const mag=Math.abs(v);if((isDiam(o)||isCycle(o))&&mag===0)return isDiam(o)?"Диаметр должен быть больше нуля":"Размер должен быть больше нуля";if(o==="Z"&&m!=="renishaw"&&(!(p.neg||v<0)||mag===0))return "Для Z значение должно быть отрицательным — касание сверху вниз";}if(needDepth(o)){const d=num(p.depth);if(d===null||Math.abs(d)===0)return "Укажите отпуск зонда — больше нуля";}return null;}
const kb=rows=>({inline_keyboard:rows});
const btn=(text,data,style)=>style?{text,callback_data:data,style}:{text,callback_data:data};
async function tg(method,body){const r=await fetch(API()+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});return r.json();}
async function say(chat,text,keyboard){return tg("sendMessage",{chat_id:chat,text,parse_mode:"HTML",reply_markup:keyboard,disable_web_page_preview:true});}
async function edit(chat,msg,text,keyboard){return tg("editMessageText",{chat_id:chat,message_id:msg,text,parse_mode:"HTML",reply_markup:keyboard,disable_web_page_preview:true});}
const escHtml=v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const NL=String.fromCharCode(10);
const TABLE_PROMPTS=["Точка 1 — X, мм","Точка 1 — Z, мм","Точка 2 — X, мм","Точка 2 — Z, мм"];
// Строка состояния: станок, щуп, система координат и номер шага.
function statusLine(s){if(s.flow==="table"&&(s.step==="table"||s.step==="tableResult")){const n=s.step==="tableResult"?4:s.fieldIndex+1;return "Выравнивание стола · значение "+n+" из 4 "+"●".repeat(n)+"○".repeat(4-n);}
 const multi=s.flow==="multi",order=multi?{machine:1,probe:2,multihead:3,wcs:3,pointop:4,pointdir:4,pointfield:4,multiresult:5}:{machine:1,wcs:2,op:3,value:4,direction:4,depth:4,result:5},n=order[s.step];if(!n)return "";
 const parts=[multi?"Многоцелевое":"Одиночное"];if(s.step!=="machine"&&s.machine)parts.push(MACHINES[s.machine]);if(multi&&n>=3&&s.t)parts.push("T"+s.t);if(multi?n>=4:n>=3)parts.push(s.wcs);
 return parts.join(" · ")+NL+"●".repeat(n)+"○".repeat(5-n)+" шаг "+n+" из 5";}
function screen(s,title,body){const st=statusLine(s);return "<b>"+escHtml(title)+"</b>"+(st?NL+"<i>"+escHtml(st)+"</i>":"")+NL+NL+body+(s._note?NL+NL+"⚠️ <b>"+escHtml(s._note)+"</b>":"");}
const STATE_V=2;
const freshState=()=>({v:STATE_V,step:"home",flow:"single",points:[],draft:null,orig:null,machine:null,op:"Z",wcs:"G54"});
async function stateGet(chat,env){const s=await env.BOT_STATE.get("chat:"+chat,"json");return s&&s.v===STATE_V?s:freshState();}
async function stateSet(chat,s,env){
  const key="chat:"+chat, value=JSON.stringify(s,(k,v)=>k.startsWith("_")?undefined:v), options={expirationTtl:86400*30};
  let lastError;
  for(let attempt=0;attempt<5;attempt++){
    try{await env.BOT_STATE.put(key,value,options);return;}
    catch(e){
      lastError=e;
      const message=String(e?.message||e);
      const limited=/429|too many requests|rate.?limit/i.test(message);
      if(!limited||attempt===4)break;
      await new Promise(resolve=>setTimeout(resolve,[1100,2200,4400,8800][attempt]));
    }
  }
  throw new Error(/429|too many requests|rate.?limit/i.test(String(lastError?.message||lastError))
    ?"Cloudflare временно ограничил сохранение. Подождите несколько секунд и повторите последнее действие."
    :"Не удалось сохранить состояние. Повторите последнее действие.");
}
function home(s){return {inline_keyboard:[[btn("🎯 Одиночное обнуление","flow:single","primary")],[btn("🧩 Многоцелевое обнуление","flow:multi","primary")],[btn("📐 Выравнивание стола","flow:table")]]};}
function back(s){return [[btn("‹ Назад","back"),btn("↺ Начать заново","restart","danger")]];}
function machineKb(){return kb([[btn("Hexagon","machine:hexagon")],[btn("Renishaw","machine:renishaw")],[btn("Haas","machine:haas")],...back()]);}
function opsKb(){return kb([[btn("⬇️ Верх детали","op:Z","primary")],[btn("➡️ Бок по X","op:X"),btn("⬆️ Бок по Y","op:Y")],[btn("⭕ Отверстие","op:D"),btn("⚫ Бобышка","op:D-")],[btn("↔️ Паз X","op:M4X"),btn("↕️ Паз Y","op:M4Y")],[btn("⏸ Выступ X","op:M5X"),btn("⏯ Выступ Y","op:M5Y")],...back()]);}
function wcsKb(m){const a=[["G54","G55","G56"],["G57","G58","G59"]].map(r=>r.map(w=>btn(w,"wcs:"+w)));if(m==="haas")a.push([btn("G154 P1","wcs:G154P1"),btn("G154 P2","wcs:G154P2"),btn("G154 P3","wcs:G154P3")]);a.push(...back());return kb(a);}
// Быстрые значения и знак для набираемых чисел.
const currentField=s=>s.step==="pointfield"?pointFields(s)[s.fieldIndex]:s.step==="table"?"table":s.step==="depth"?"depth":null;
const fieldKey=s=>[s.step,s.op,s.points?.length||0,s.step==="depth"?0:s.fieldIndex||0].join(".");
const signable=f=>["x","y","app","start","safe","table"].includes(f);
const signActive=s=>signable(currentField(s))&&s.signFor===fieldKey(s);
const QUICK={x:["0"],y:["0"],app:["5","10","50"],start:["5","-5","-10"],feed:["300","500","1000"],safe:["50","100","200"],depth:["5","10"],table:["0"]};
const minus=v=>String(v).replace("-","−");
function inputRows(s){const f=currentField(s);if(!f)return [];const key=fieldKey(s),rows=[];if(QUICK[f])rows.push(QUICK[f].map(v=>btn(minus(v),"q:"+key+":"+v)));
 if(s.step==="pointfield"&&["x","y","app","start","feed","safe"].includes(f)&&s.points.length){const v=s.points[s.points.length-1][f];rows.push([btn("Как в точке "+s.points.length+": "+minus(v),"q:"+key+":"+v,"success")]);}
 if(signable(f))rows.push([btn(signActive(s)?"Знак ввода: − (нажмите для +)":"Знак ввода: + (нажмите для −)","sign:"+key,signActive(s)?"primary":undefined)]);return rows;}
const signHint=s=>signActive(s)?NL+"Набранное число будет <b>отрицательным</b>.":"";
function enteredLine(s){const d=s.draft,names={val:"Размер",depth:"Отпуск",x:"X",y:"Y",app:"Подход",start:"Опускание",feed:"F",safe:"Безоп."},list=pointFields(s).slice(0,s.fieldIndex).filter(f=>d.entered[f]).map(f=>names[f]+" "+minus(d[f]));if(d.dirSet)list.unshift("Направление "+(d.neg?"−":"+"));return OPS[d.op]+(list.length?": "+list.join(" · "):"");}
const copyRow=code=>code&&code.length<=256?[[{text:"📋 Скопировать код",copy_text:{text:code},style:"success"}]]:[];
function opPrompt(s){const o=s.op,m=s.machine;if(!needSingleValue(m,o))return "Renishaw выполнит касание автоматически.";if(["X","Y"].includes(o))return "Введите значение по "+o+", мм. Знак определяет направление (например, 10 или -10).";return o==="D"?"Введите внутренний диаметр, мм":o==="D-"?"Введите наружный диаметр, мм":isCycle(o)?"Введите размер паза / выступа, мм":o==="Z"?(m==="haas"?"Введите расстояние касания по Z, мм":"Введите Z над деталью, мм"):"Введите значение по "+o+", мм";}
// Telegram не принимает сообщения длиннее 4096 символов: длинную программу делим по строкам.
function splitCode(code){const parts=[];let cur="";for(const line of String(code).split("\n")){if(cur&&cur.length+line.length+1>3500){parts.push(cur);cur=line;}else cur=cur?cur+"\n"+line:line;}parts.push(cur);return parts;}
// Поля текущей точки по порядку ввода.
function pointFields(s){const f=[];if(needValue(s.machine,s.op))f.push("val");if(needDepth(s.op))f.push("depth");return f.concat(["x","y","app","start","feed","safe"]);}
const pointNeedsDir=s=>needDir(s.machine,s.op)&&!fixedNeg(s.machine,s.op);
const dirIndex=s=>needValue(s.machine,s.op)?1:0;
function newDraft(s){const prev=s.points[s.points.length-1]||{};return {op:s.op,val:"",neg:fixedNeg(s.machine,s.op),depth:"10",x:"0",y:"0",xNeg:false,yNeg:false,app:prev.app??"50",start:prev.start??"5",startNeg:false,feed:prev.feed??"500",safe:prev.safe??"200",entered:{},dirSet:false};}
// Проверка значения сразу при вводе, чтобы неверная точка не попала в программу.
function checkField(s,f,v){const d=s.draft;if(f==="val")return validate(s.machine,s.op,{val:String(v),neg:fixedNeg(s.machine,s.op),depth:"10"});if(f==="depth"&&Math.abs(v)===0)return "Отпуск зонда должен быть больше нуля.";if(f==="feed"&&v<=0)return "Подача должна быть больше 0.";if(f==="start"){const app=num(d.app);if(!(app>v))return "Z опускания должна быть ниже Z подхода ("+dot(app)+"). Введите другое значение или нажмите «Назад», чтобы изменить Z подхода.";}if(f==="app"&&d.entered.start&&!(v>num(d.start)))return "Z подхода должна быть выше Z опускания ("+dot(num(d.start))+").";return null;}
// Если Telegram не принял оформление кнопок, повторяем без цветов и копирования.
const plainKb=k=>k&&{inline_keyboard:k.inline_keyboard.map(r=>r.filter(b=>!b.copy_text).map(({style,...b})=>b)).filter(r=>r.length)};
const remove=async(chat,id)=>{try{await tg("deleteMessage",{chat_id:chat,message_id:id});}catch{}};
// Один диалог — одно сообщение-панель: обновляем его, а новое создаём только если обновить нельзя.
async function panel(chat,s,env,text,keyboard,fresh){const old=s.panel;
 if(old&&!fresh){let r=await edit(chat,old,text,keyboard);if(r?.ok||/not modified/i.test(r?.description||""))return;r=await edit(chat,old,text,plainKb(keyboard));if(r?.ok||/not modified/i.test(r?.description||""))return;}
 let r=await say(chat,text,keyboard);if(!r?.ok)r=await say(chat,text,plainKb(keyboard));if(!r?.ok)throw new Error("Telegram не принял сообщение.");
 if(old)await remove(chat,old);s.panel=r.result?.message_id;await stateSet(chat,s,env);}
async function showStep(chat,s,env){await stateSet(chat,s,env);await askNext(chat,s,env);}
async function warn(chat,s,env,text){s._note=text;await askNext(chat,s,env);}
async function askNext(chat,s,env,fresh){let text="",keyboard=null;
  if(s.extra?.length){for(const id of s.extra)await remove(chat,id);s.extra=[];fresh=true;}
  if(s.step==="home"){text=screen(s,"ОБНУЛЕНИЕ ЧПУ","Выберите режим работы.");keyboard=home(s);}
  else if(s.step==="machine"){text=screen(s,"ВЫБОР СТАНКА","Выберите станок."+(s.flow==="multi"&&s.points.length?NL+"Если выбрать другой станок, введённые точки удалятся.":""));keyboard=machineKb();}
  else if(s.step==="op"){text=screen(s,"ЧТО ОБНУЛЯЕМ?","Выберите операцию.");keyboard=opsKb();}
  else if(s.step==="wcs"){text=screen(s,"СИСТЕМА КООРДИНАТ","Выберите рабочую систему.");keyboard=wcsKb(s.machine);}
  else if(s.step==="value"){text=screen(s,OPS[s.op].toUpperCase(),"<b>"+escHtml(opPrompt(s))+"</b>");keyboard=kb(back(s));}
  else if(s.step==="direction"){text=screen(s,"НАПРАВЛЕНИЕ",escHtml(OPS[s.op])+": выберите сторону подхода щупа.");keyboard=kb([[btn("＋ Направление +","dir:0","primary"),btn("－ Направление −","dir:1","primary")],...back(s)]);}
  else if(s.step==="depth"){text=screen(s,"ОТПУСК ЗОНДА","<b>Введите отпуск зонда, мм</b>"+NL+"Больше нуля.");keyboard=kb([...inputRows(s),...back(s)]);}
  else if(s.step==="result"){text=screen(s,"✅ ГОТОВАЯ КОМАНДА",escHtml(OPS[s.op])+NL+"<pre>"+escHtml(s.code)+"</pre>");keyboard=kb([...copyRow(s.code),[btn("Новое обнуление","restart","primary")],[btn("‹ Назад","back")]]);}
  else if(s.step==="probe"){text=screen(s,"ВЫБОР ЩУПА","Выберите щуп.");keyboard=kb(Object.keys(PROBES).filter(t=>PROBES[t].includes(s.machine)).map(t=>[btn("T"+t,"probe:"+t)]).concat(back(s)));}
  else if(s.step==="multihead"){text=screen(s,"СИСТЕМА КООРДИНАТ","Выберите рабочую систему.");keyboard=wcsKb(s.machine);}
  else if(s.step==="pointop"){text=screen(s,"ТОЧКА "+(s.points.length+1),"Выберите операцию.");keyboard=opsKb();}
  else if(s.step==="pointdir"){text=screen(s,"ТОЧКА "+(s.points.length+1)+" · НАПРАВЛЕНИЕ","Ось "+escHtml(s.op)+": выберите сторону подхода щупа.");keyboard=kb([[btn("＋ Направление +","dir:0","primary"),btn("－ Направление −","dir:1","primary")],...back(s)]);}
  else if(s.step==="pointfield"){const d=s.draft,f=pointFields(s)[s.fieldIndex],has=!!d.entered[f];text=screen(s,"ТОЧКА "+(s.points.length+1),escHtml(enteredLine(s))+NL+NL+"<b>"+escHtml(s.prompt)+"</b>"+(has?NL+"Сейчас: <code>"+escHtml(d[f])+"</code>. Введите новое значение или оставьте.":"")+signHint(s));keyboard=kb([...(has?[[btn("Оставить "+minus(d[f]),"keep:"+f,"success")]]:[]),...inputRows(s),...back(s)]);}
  else if(s.step==="multiresult"){const parts=splitCode(s.code),title="✅ ПРОГРАММА ГОТОВА · точек: "+s.points.length;keyboard=kb([...copyRow(s.code),[btn("➕ Добавить точку","addpoint","primary")],[btn("Изменить последнюю точку","back")],[btn("Станок, щуп, система координат","setup")],[btn("↺ Новая программа","restart","danger")]]);
   if(parts.length>1){const ids=[];for(let i=0;i<parts.length-1;i++){const r=await say(chat,"<pre>"+escHtml(parts[i])+"</pre>");if(!r?.ok)throw new Error("Не удалось отправить программу целиком. Не используйте неполный код.");ids.push(r.result?.message_id);}s.extra=ids;await panel(chat,s,env,screen(s,title+" · часть "+parts.length+" из "+parts.length,"<pre>"+escHtml(parts[parts.length-1])+"</pre>"),keyboard,true);await stateSet(chat,s,env);return;}
   text=screen(s,title,"<pre>"+escHtml(s.code)+"</pre>"+NL+"Нажмите на код, чтобы скопировать.");}
  else if(s.step==="table"){text=screen(s,"ВЫРАВНИВАНИЕ СТОЛА",(s.table.length?escHtml(s.table.map((v,i)=>["X1","Z1","X2"][i]+" "+minus(v)).join(" · "))+NL+NL:"")+"<b>"+escHtml(s.prompt)+"</b>"+signHint(s));keyboard=kb([...inputRows(s),...back(s)]);}
  else if(s.step==="tableResult"){text=screen(s,"✅ РЕЗУЛЬТАТ ВЫРАВНИВАНИЯ","<b>"+escHtml(s.prompt)+"</b>");keyboard=kb([[btn("Новое измерение","table:restart","primary")],...back(s)]);}
  await panel(chat,s,env,text,keyboard,fresh);
}
async function start(chat,s,env,fresh){const keep={panel:s.panel,extra:s.extra};for(const k of Object.keys(s))delete s[k];Object.assign(s,freshState(),keep);await stateSet(chat,s,env);await askNext(chat,s,env,fresh);}
function buildSingle(s){const raw=needSingleValue(s.machine,s.op)?num(s.val):null,v=raw===null?null:Math.abs(raw),d=needDepth(s.op)?Math.abs(num(s.depth)):null;const signed=v===null?null:(needDir(s.machine,s.op)?(s.neg?-v:v):(s.neg||raw<0?-v:v));s.code=singleCode(s.machine,s.op,wNumOf(s.wcs),signed,!!s.neg,d);s.step="result";}
function multiBuild(s){const t=s.t,w=wNumOf(s.wcs),m=s.machine;const names={Z:"Z",X:"X",Y:"Y",D:"D VNUTR","D-":"D NARUZH",M4X:"PAZ X",M4Y:"PAZ Y",M5X:"VYSTUP X",M5Y:"VYSTUP Y"},zero={Z:"ZERO Z PLOSKOST",X:"ZERO X TOREC",Y:"ZERO Y TOREC",D:"ZERO VNUTRENNIJ DIAMETR","D-":"ZERO NARUZHNIJ DIAMETR",M4X:"PAZ X",M4Y:"PAZ Y",M5X:"VYSTUP X",M5Y:"VYSTUP Y"};let kinds=[];for(const p of s.points)if(!kinds.includes(names[p.op]))kinds.push(names[p.op]);let comment="OBNULENIE";for(let i=0;i<kinds.length;i++){const c=comment+(i?", ":" ")+kinds[i];if(c.length>60){comment+=" ...";break;}comment=c;}
 const safe0=num(s.points[0].safe);if(safe0===null)throw Error("Точка 1: укажите безопасную Z");const lines=["T"+t+"M06;","("+comment+");","",s.wcs+"G0G90;","G43Z"+dot(safe0)+"H"+t+";"];
 for(let i=0;i<s.points.length;i++){const p=s.points[i],n="Точка "+(i+1)+": ",err=validate(m,p.op,p);if(err)throw Error(n+err);const diam=isDiam(p.op),cycle=isCycle(p.op),xn=num(p.x),yn=num(p.y);let x=Math.abs(xn||0),y=Math.abs(yn||0);if(p.xNeg||(xn!==null&&xn<0))x=-x;if(p.yNeg||(yn!==null&&yn<0))y=-y;const v=needValue(m,p.op)?num(p.val):null,val=v===null?null:Math.abs(v),signed=val===null?null:(needDir(m,p.op)?(p.neg?-val:val):(p.neg||v<0?-val:val)),depth=needDepth(p.op)?Math.abs(num(p.depth)):null,app=num(p.app),feed=num(p.feed),safe=num(p.safe),z0=num(p.start);if(app===null)throw Error(n+"укажите Z подхода");if(feed===null||feed<=0)throw Error(n+"подача должна быть больше 0");if(safe===null)throw Error(n+"укажите безопасную Z");if(z0===null)throw Error(n+"укажите Z опускания");const z=(p.startNeg||z0<0)?-Math.abs(z0):Math.abs(z0);if(!(app>z))throw Error(n+"Z подхода должна быть выше Z опускания");let probe;if(m==="haas")probe=haasLine(p.op,w,(diam||cycle)?val:signed,depth)+";";else if(m==="renishaw")probe=renLine(p.op,w,p.neg,val,depth);else if(cycle)probe=hexCycleLine(p.op,w,val,depth);else probe="G65 P9103 A91 W"+w+" "+hexTokens(p.op,signed,depth).join(" ")+";";lines.push("X"+dot(x)+"Y"+dot(y)+";","Z"+dot(app)+";","G1Z"+dot(z)+"F"+dot(feed)+";",probe,"G0Z"+dot(safe)+";","("+zero[p.op]+");");}lines.push("M0;");return lines.join("\n");}
async function handleText(chat,text,s,env,fromButton){if(text==="/start"||text==="/menu"||text==="/cancel"){await start(chat,s,env,true);return;}
 if(!fromButton&&signActive(s)){const n=num(text);if(n!==null)text=String(-Math.abs(n));}
 if(s.step==="value"){const v=num(text);if(needSingleValue(s.machine,s.op)&&v===null){await warn(chat,s,env,"Введите корректное число (можно с запятой).");return;}if((isDiam(s.op)||isCycle(s.op))&&v===0){await warn(chat,s,env,"Размер должен быть больше нуля.");return;}s.val=String(v??"");if(["X","Y"].includes(s.op)){s.neg=v<0;if(needDepth(s.op))s.step="depth";else buildSingle(s);}else if(needDir(s.machine,s.op)&&!fixedNeg(s.machine,s.op)){const e=validate(s.machine,s.op,s);if(e){await warn(chat,s,env,e);return;}s.step="direction";await stateSet(chat,s,env);await askNext(chat,s,env);return;}s.neg=fixedNeg(s.machine,s.op)||(v!==null&&v<0);if(needDepth(s.op))s.step="depth";else{const e=validate(s.machine,s.op,s);if(e){await warn(chat,s,env,e);return;}buildSingle(s);} }
 else if(s.step==="depth"){const v=num(text);if(v===null||Math.abs(v)===0){await warn(chat,s,env,"Отпуск зонда должен быть больше нуля.");return;}s.depth=String(Math.abs(v));const e=validate(s.machine,s.op,s);if(e){await warn(chat,s,env,e);return;}buildSingle(s);}
 else if(s.step==="pointfield"){const v=num(text);if(v===null){await warn(chat,s,env,"Введите корректное число.");return;}const f=pointFields(s)[s.fieldIndex],err=checkField(s,f,v);if(err){await warn(chat,s,env,err);return;}s.draft[f]=String(f==="depth"?Math.abs(v):v);s.draft.entered[f]=true;s.signFor=null;s.fieldIndex++;await nextPointField(chat,s,env);return;}
 else if(s.step==="table"){const v=num(text);if(v===null){await warn(chat,s,env,"Введите корректное число.");return;}s.table[s.fieldIndex]=v;s.signFor=null;s.fieldIndex++;if(s.fieldIndex<4){s.prompt=["Точка 1 — X, мм","Точка 1 — Z, мм","Точка 2 — X, мм","Точка 2 — Z, мм"][s.fieldIndex];await stateSet(chat,s,env);await askNext(chat,s,env);return;}const [x1,z1,x2,z2]=s.table,dx=x2-x1,dz=z2-z1;if(Math.abs(dx)<10){s.table=[];s.fieldIndex=0;s.prompt="Точки слишком близко по X (меньше 10 мм). Начните измерение заново. Точка 1 — X, мм";}else{const ang=Math.atan2(dx<0?-dz:dz,Math.abs(dx))*180/Math.PI,fix=-ang,absR=Math.round(Math.abs(fix)*1000)/1000,dir=fix*1>=0?"B+":"B−",full=dir==="B+"?absR:Math.round((360-absR)*1000)/1000,aa=Math.abs(fix),dg=Math.floor(aa),mf=(aa-dg)*60,mi=Math.floor(mf),sec=(mf-mi)*60,dms=dg+"° "+mi+"' "+sec.toFixed(1)+'"';s.prompt=(absR===0?"Стол уже параллелен оси X":"Поверни стол по "+dir+" на "+absR.toFixed(3)+"° ("+full.toFixed(3)+")")+"\n"+dms+" · ΔX "+dx.toFixed(3)+" · ΔZ "+dz.toFixed(3)+" · наклон "+ang.toFixed(3)+"°";s.step="tableResult";}if(s.step!=="tableResult")s.step="table";await stateSet(chat,s,env);await askNext(chat,s,env);return;}
 else {await warn(chat,s,env,"Используйте кнопки для продолжения или /start для начала.");return;}
 await stateSet(chat,s,env);await askNext(chat,s,env);
}
async function nextPointField(chat,s,env,msg){const d=s.draft,fields=pointFields(s);
 if(pointNeedsDir(s)&&!d.dirSet&&s.fieldIndex===dirIndex(s)){s.step="pointdir";await showStep(chat,s,env,msg);return;}
 if(s.fieldIndex>=fields.length){const points=s.points.concat([d]);s.code=multiBuild({...s,points});s.points=points;s.draft=null;s.orig=null;s.step="multiresult";await showStep(chat,s,env,msg);return;}
 const f=fields[s.fieldIndex];s.step="pointfield";s.prompt=({val:opPrompt(s),depth:(s.op==="D-"?"Отпуск зонда за деталь":"Отпуск зонда за край")+" (мм), больше нуля",x:"X координата точки, мм",y:"Y координата точки, мм",app:"Z подхода, мм",start:"Z опускания, мм",feed:"Подача F, мм/мин",safe:"Безопасная Z, мм"})[f];await showStep(chat,s,env,msg);}
async function goBack(chat,msg,s,env){const m=s.machine,multi=s.flow==="multi";s.signFor=null;
 if(s.step==="pointfield"){if(pointNeedsDir(s)&&s.fieldIndex===dirIndex(s)){s.draft.dirSet=false;s.step="pointdir";}else if(s.fieldIndex===0){s.draft=null;s.step="pointop";}else{s.fieldIndex--;await nextPointField(chat,s,env,msg);return;}}
 else if(s.step==="pointdir"){if(dirIndex(s)>0){s.fieldIndex=0;await nextPointField(chat,s,env,msg);return;}s.draft=null;s.step="pointop";}
 else if(s.step==="multiresult"){const d=s.points.pop();s.orig=structuredClone(d);s.draft=d;s.op=d.op;s.fieldIndex=pointFields(s).length-1;await nextPointField(chat,s,env,msg);return;}
 else if(s.step==="pointop"){if(s.orig){s.points.push(s.orig);s.orig=null;}if(s.points.length){s.code=multiBuild(s);s.step="multiresult";}else s.step="multihead";}
 else if(s.step==="table"&&s.fieldIndex>0){s.fieldIndex--;s.table.length=s.fieldIndex;s.prompt=TABLE_PROMPTS[s.fieldIndex];}
 else{const beforeDepth=needValue(m,s.op)?"value":"op";const map={machine:multi&&s.points.length?"multiresult":"home",wcs:"machine",op:"wcs",value:"op",direction:beforeDepth,depth:beforeDepth,result:needDepth(s.op)?"depth":needDir(m,s.op)&&!fixedNeg(m,s.op)?"direction":beforeDepth,probe:"machine",multihead:"probe",table:"home",tableResult:"home"};s.step=map[s.step]||(multi?"multihead":"home");if(s.step==="multiresult")s.code=multiBuild(s);}
 await showStep(chat,s,env,msg);}
// Кнопки старых сообщений не должны менять диалог на другом шаге.
const STEPS_FOR={flow:["home"],machine:["machine"],probe:["probe"],wcs:["wcs","multihead"],op:["op","pointop"],dir:["direction","pointdir"],q:["pointfield","depth","table"],sign:["pointfield","table"],addpoint:["multiresult"],setup:["multiresult"],keep:["pointfield"],table:["tableResult"]};
async function callback(chat,msg,data,s,env){if(data==="restart"){await start(chat,s,env);return;}if(data==="back"){await goBack(chat,msg,s,env);return;}
 const kind=data.split(":")[0];if(!STEPS_FOR[kind]||!STEPS_FOR[kind].includes(s.step)){await warn(chat,s,env,"Эта кнопка уже не действует на этом шаге.");return;}
 const arg=data.slice(kind.length+1);
 if(kind==="q"||kind==="sign"){const i=arg.indexOf(":"),key=kind==="q"?arg.slice(0,i):arg;if(key!==fieldKey(s)){await warn(chat,s,env,"Эта кнопка относится к другому полю.");return;}
  if(kind==="q"){await handleText(chat,arg.slice(i+1),s,env,true);return;}s.signFor=s.signFor===key?null:key;await showStep(chat,s,env);return;}
 if(kind==="table"){s.table=[];s.fieldIndex=0;s.prompt=TABLE_PROMPTS[0];s.step="table";}
 else if(kind==="flow"){s.flow=arg;s.machine=null;s.points=[];s.draft=null;s.orig=null;s.step=arg==="table"?"table":"machine";if(arg==="table"){s.table=[];s.fieldIndex=0;s.prompt=TABLE_PROMPTS[0];}}
 else if(kind==="machine"){if(!MACHINES[arg])return;if(s.machine!==arg){s.points=[];s.draft=null;s.orig=null;}s.machine=arg;s.step=s.flow==="multi"?"probe":"wcs";}
 else if(kind==="probe"){if(!PROBES[arg]?.includes(s.machine))return;s.t=arg;s.step="multihead";}
 else if(kind==="wcs"){s.wcs=validWcs(s.machine,arg)?arg:"G54";if(s.flow!=="multi")s.step="op";else if(s.points.length){s.code=multiBuild(s);s.step="multiresult";}else s.step="pointop";}
 else if(kind==="op"){if(!OPS[arg])return;s.op=arg;s.val="";s.depth="";s.neg=fixedNeg(s.machine,arg);if(s.flow==="multi"){s.draft=newDraft(s);s.fieldIndex=0;await nextPointField(chat,s,env,msg);return;}if(needSingleValue(s.machine,arg))s.step="value";else if(needDir(s.machine,arg))s.step="direction";else if(needDepth(arg))s.step="depth";else buildSingle(s);}
 else if(kind==="dir"){const neg=arg==="1";if(s.step==="pointdir"){s.draft.neg=neg;s.draft.dirSet=true;s.fieldIndex=dirIndex(s);await nextPointField(chat,s,env,msg);return;}s.neg=neg;if(needDepth(s.op))s.step="depth";else{const e=validate(s.machine,s.op,s);if(e){await warn(chat,s,env,e);return;}buildSingle(s);}}
 else if(kind==="addpoint"){s.step="pointop";}
 else if(kind==="setup"){s.step="machine";}
 else if(kind==="keep"){const f=pointFields(s)[s.fieldIndex];if(arg!==f||!s.draft.entered[f]){await askNext(chat,s,env);return;}const e=checkField(s,f,num(s.draft[f]));if(e){await warn(chat,s,env,e);return;}s.fieldIndex++;await nextPointField(chat,s,env,msg);return;}
 await showStep(chat,s,env,msg);}
export default {async fetch(req,env){globalThis.BOT_TOKEN=env.BOT_TOKEN;
  const url=new URL(req.url);
  // Protected bot profile setup: name, descriptions and command menu.
  if(url.pathname==="/setup-profile"&&req.method==="GET"){
    return new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>CNC Helper — профиль</title><main style="font:16px system-ui;max-width:520px;margin:12vh auto;padding:24px"><h2>CNC Helper</h2><p>Обновить название и описание бота для режима обнуления ЧПУ.</p><button id="go" style="font:inherit;padding:12px 18px">Обновить профиль бота</button><p id="status"></p></main><script>document.getElementById("go").onclick=async()=>{const secret=prompt("Введи сохранённый WEBHOOK_SECRET из iPhone Паролей");if(!secret)return;const s=document.getElementById("status");s.textContent="Обновляем…";try{const r=await fetch(location.pathname,{method:"POST",headers:{"X-Setup-Secret":secret}});s.textContent=await r.text()}catch(e){s.textContent="Ошибка соединения. Попробуй ещё раз."}};</script>`,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store"}});
  }
  if(url.pathname==="/setup-profile"&&req.method==="POST"){
    if(!env.WEBHOOK_SECRET||req.headers.get("X-Setup-Secret")!==env.WEBHOOK_SECRET)return new Response("Неверный секрет. Настройка отклонена.",{status:403,headers:{"cache-control":"no-store"}});
    if(!env.BOT_TOKEN)return new Response("В Cloudflare не задан BOT_TOKEN.",{status:500});
    const base="https://api.telegram.org/bot"+env.BOT_TOKEN+"/";
    const calls=[
      ["setMyName",{name:"CNC Helper — Обнуление"}],
      ["setMyDescription",{description:"Бот для обнуления станка ЧПУ. Выберите станок и операцию, задайте необходимые параметры — получите готовую команду G-кода."}],
      ["setMyShortDescription",{short_description:"Обнуление станка ЧПУ. Выбор станка, операции и готовая команда G-кода."}],
      ["setMyCommands",{commands:[{command:"start",description:"Открыть меню обнуления"},{command:"menu",description:"Вернуться в меню"},{command:"cancel",description:"Начать заново"}]}]
    ];
    try{
      const results=[];
      for(const [method,body] of calls){
        const response=await fetch(base+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
        const result=await response.json();
        results.push({method,ok:!!result.ok,description:result.description||""});
        if(!result.ok)return new Response("Не удалось выполнить "+method+": "+(result.description||"ошибка Telegram"),{status:502,headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
      }
      return new Response("Готово. Название, описание и команды бота обновлены. Фото профиля нужно отдельно установить через BotFather.",{headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
    }catch(e){return new Response("Не удалось связаться с Telegram API.",{status:502});}
  }
  if(url.pathname==="/setup-profile")return new Response("Method not allowed",{status:405,headers:{Allow:"GET, POST"}});
  // Protected Telegram command-menu setup. The secret is entered locally and sent only to this Worker over HTTPS.
  if(url.pathname==="/setup-commands"&&req.method==="GET"){
    return new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>CNC Helper — команды</title><main style="font:16px system-ui;max-width:520px;margin:12vh auto;padding:24px"><h2>CNC Helper</h2><p>Добавить команды в меню Telegram.</p><button id="go" style="font:inherit;padding:12px 18px">Показать команды в Telegram</button><p id="status"></p></main><script>document.getElementById("go").onclick=async()=>{const secret=prompt("Введи сохранённый WEBHOOK_SECRET из iPhone Паролей");if(!secret)return;const s=document.getElementById("status");s.textContent="Настраиваем…";try{const r=await fetch(location.pathname,{method:"POST",headers:{"X-Setup-Secret":secret}});s.textContent=await r.text()}catch(e){s.textContent="Ошибка соединения. Попробуй ещё раз."}};</script>`,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store"}});
  }
  if(url.pathname==="/setup-commands"&&req.method==="POST"){
    if(!env.WEBHOOK_SECRET||req.headers.get("X-Setup-Secret")!==env.WEBHOOK_SECRET)return new Response("Неверный секрет. Настройка отклонена.",{status:403,headers:{"cache-control":"no-store"}});
    if(!env.BOT_TOKEN)return new Response("В Cloudflare не задан BOT_TOKEN.",{status:500});
    try{
      const response=await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/setMyCommands",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({commands:[{command:"start",description:"Открыть главное меню"},{command:"menu",description:"Вернуться в меню"},{command:"cancel",description:"Начать заново"}]})});
      const result=await response.json();
      if(!result.ok)return new Response("Telegram не принял команды: "+(result.description||"неизвестная ошибка"),{status:502,headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
      return new Response("Готово. Команды добавлены в меню Telegram. Открой чат с ботом и нажми /.",{headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
    }catch(e){return new Response("Не удалось связаться с Telegram API.",{status:502});}
  }
  if(url.pathname==="/setup-commands")return new Response("Method not allowed",{status:405,headers:{Allow:"GET, POST"}});
  // One-tap setup page: it can only register this Worker URL and never reveals either secret.
  if(url.pathname==="/setup-webhook"&&req.method==="GET"){
    return new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>CNC Helper — подключение</title><main style="font:16px system-ui;max-width:520px;margin:12vh auto;padding:24px"><h2>CNC Helper</h2><p>Для защиты введи сохранённый в iPhone пароль WEBHOOK_SECRET. Он отправится только этому Worker по HTTPS и не попадёт в адресную строку.</p><button id="go" style="font:inherit;padding:12px 18px">Подключить Telegram</button><p id="status"></p></main><script>document.getElementById("go").onclick=async()=>{const secret=prompt("Введи свой WEBHOOK_SECRET из iPhone Паролей");if(!secret)return;const s=document.getElementById("status");s.textContent="Подключаем…";try{const r=await fetch(location.pathname,{method:"POST",headers:{"X-Setup-Secret":secret}});s.textContent=await r.text()}catch(e){s.textContent="Ошибка соединения. Попробуй ещё раз."}};</script>`,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store"}});
  }
  if(url.pathname==="/setup-webhook"&&req.method==="POST"){
    if(req.headers.get("X-Setup-Secret")!==env.WEBHOOK_SECRET)return new Response("Неверный секрет. Подключение отклонено.",{status:403});
    if(!env.BOT_TOKEN||!env.WEBHOOK_SECRET)return new Response("В Cloudflare не заданы BOT_TOKEN или WEBHOOK_SECRET.",{status:500});
    if(!/^[A-Za-z0-9_-]{1,256}$/.test(env.WEBHOOK_SECRET))return new Response("WEBHOOK_SECRET должен содержать только латинские буквы, цифры, дефис и подчёркивание (1–256 символов).",{status:400});
    try{
      const response=await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/setWebhook",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({url:url.origin+"/",secret_token:env.WEBHOOK_SECRET,allowed_updates:["message","callback_query"]})});
      const result=await response.json();
      if(!result.ok)return new Response("Telegram не принял настройку: "+(result.description||"неизвестная ошибка"),{status:502,headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
      return new Response("Готово. Telegram подключён к CNC Helper Worker.",{headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
    }catch(e){return new Response("Не удалось связаться с Telegram API.",{status:502});}
  }
  if(url.pathname==="/setup-webhook")return new Response("Method not allowed",{status:405,headers:{Allow:"GET, POST"}});
if(req.method==="GET")return new Response("CNC Helper bot webhook is running");if(req.method!=="POST")return new Response("Method not allowed",{status:405});if(req.headers.get("X-Telegram-Bot-Api-Secret-Token")!==env.WEBHOOK_SECRET)return new Response("Forbidden",{status:403});let update;try{update=await req.json();}catch{return new Response("Bad Request",{status:400});}const msg=update.message,cb=update.callback_query,chat=msg?.chat?.id??cb?.message?.chat?.id;if(!chat)return new Response("ok");let s=await stateGet(chat,env);try{if(cb){const id=cb.message.message_id;if(s.panel&&id!==s.panel){await tg("answerCallbackQuery",{callback_query_id:cb.id,text:"Это старое сообщение. Отправьте /start.",show_alert:true});}else{await tg("answerCallbackQuery",{callback_query_id:cb.id});s.panel=id;await callback(chat,id,cb.data,s,env);}}else if(msg?.text){await handleText(chat,msg.text,s,env);await remove(chat,msg.message_id);}}catch(e){const text="Ошибка: "+(e?.message||"не удалось обработать запрос");try{await warn(chat,await stateGet(chat,env),env,text);}catch{await say(chat,escHtml(text));}}return new Response("ok");}};
