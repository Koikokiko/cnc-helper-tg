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
const btn=(text,data)=>({text,callback_data:data});
async function tg(method,body){const r=await fetch(API()+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});return r.json();}
async function say(chat,text,keyboard){return tg("sendMessage",{chat_id:chat,text,parse_mode:"HTML",reply_markup:keyboard,disable_web_page_preview:true});}
async function edit(chat,msg,text,keyboard){return tg("editMessageText",{chat_id:chat,message_id:msg,text,parse_mode:"HTML",reply_markup:keyboard,disable_web_page_preview:true});}
const escHtml=v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const NL=String.fromCharCode(10);
function screen(step,title,body){return "<b>CNC HELPER</b>"+NL+NL+"<b>"+escHtml(title)+"</b>"+NL+NL+body;}
async function stateGet(chat,env){return await env.BOT_STATE.get("chat:"+chat,"json")||{step:"home",flow:"single",points:[]};}
async function stateSet(chat,s,env){
  const key="chat:"+chat, value=JSON.stringify(s), options={expirationTtl:86400*30};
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
function home(s){return {inline_keyboard:[[btn("▣  Одиночное обнуление","flow:single")],[btn("▦  Многоцелевое обнуление","flow:multi")],[btn("⌁  Выравнивание стола","flow:table")]]};}
function back(s){return [[btn("Назад","back"),btn("Начать заново","restart")]];}
function machineKb(){return kb([[btn("Hexagon","machine:hexagon")],[btn("Renishaw","machine:renishaw")],[btn("Haas","machine:haas")],...back()]);}
function opsKb(){return kb([[btn("Верх детали","op:Z")],[btn("Бок по X","op:X"),btn("Бок по Y","op:Y")],[btn("Отверстие","op:D"),btn("Бобышка","op:D-")],[btn("Паз X","op:M4X"),btn("Паз Y","op:M4Y")],[btn("Выступ X","op:M5X"),btn("Выступ Y","op:M5Y")],...back()]);}
function wcsKb(m){const a=[["G54","G55","G56"],["G57","G58","G59"]].map(r=>r.map(w=>btn(w,"wcs:"+w)));if(m==="haas")a.push([btn("G154 P1","wcs:G154P1"),btn("G154 P2","wcs:G154P2"),btn("G154 P3","wcs:G154P3")]);a.push(...back());return kb(a);}
function opPrompt(s){const o=s.op,m=s.machine;if(!needValue(m,o))return "Renishaw выполнит касание автоматически.";return o==="D"?"Введите внутренний диаметр, мм":o==="D-"?"Введите наружный диаметр, мм":isCycle(o)?"Введите размер паза / выступа, мм":o==="Z"?(m==="haas"?"Введите расстояние касания по Z, мм":"Введите Z над деталью, мм"):"Введите значение по "+o+", мм";}
async function askNext(chat,s,env,editMsg){let text="",keyboard=null;
  const machine=s.machine?MACHINES[s.machine].toUpperCase()+" · "+CYCLES[s.machine]:"";
  if(s.step==="home"){text=screen("00","ОБНУЛЕНИЕ ЧПУ","Выберите режим работы.");keyboard=home(s);}
  else if(s.step==="machine"){text=screen("01","ВЫБОР СТАНКА","Выберите станок.");keyboard=machineKb();}
  else if(s.step==="op"){text=screen("02","ВЫБОР ОПЕРАЦИИ","Выберите операцию.");keyboard=opsKb();}
  else if(s.step==="wcs"){text=screen("02","СИСТЕМА КООРДИНАТ","Выберите рабочую систему.");keyboard=wcsKb(s.machine);}
  else if(s.step==="value"){text=screen("03",OPS[s.op].toUpperCase(),"<b>"+escHtml(opPrompt(s))+"</b>");keyboard=kb(back(s));}
  else if(s.step==="direction"){text=screen("04","НАПРАВЛЕНИЕ","Выберите сторону подхода щупа.");keyboard=kb([[btn("Направление +","dir:0"),btn("Направление −","dir:1")],...back(s)]);}
  else if(s.step==="depth"){text=screen("04","ОТПУСК ЗОНДА","<b>Введите отпуск зонда, мм</b>"+NL+"Больше нуля.");keyboard=kb(back(s));}
  else if(s.step==="result"){text=screen("05","ГОТОВАЯ КОМАНДА","<pre>"+escHtml(s.code)+"</pre>"+NL+"<code>"+escHtml(MACHINES[s.machine]+" · "+s.wcs+" · "+OPS[s.op])+"</code>");keyboard=kb([[btn("Скопировать код","copy")],[btn("Новое обнуление","restart")]]);}
  else if(s.step==="probe"){text=screen("02","ВЫБОР ЩУПА","Выберите щуп.");keyboard=kb(Object.keys(PROBES).filter(t=>PROBES[t].includes(s.machine)).map(t=>[btn("T"+t,"probe:"+t)]).concat(back(s)));}
  else if(s.step==="multihead"){text=screen("03","СИСТЕМА КООРДИНАТ","Выберите рабочую систему.");keyboard=wcsKb(s.machine);}
  else if(s.step==="pointop"){text=screen("04","ТОЧКА "+(s.points.length+1),"Выберите операцию.");keyboard=opsKb();}
  else if(s.step==="pointdir"){text=screen("05","НАПРАВЛЕНИЕ","Точка "+s.points.length+" · ось "+escHtml(s.op)+NL+"Выберите сторону подхода щупа:");keyboard=kb([[btn("＋  Направление +","dir:0"),btn("－  Направление −","dir:1")],...back(s)]);}
  else if(s.step==="pointfield"){text=screen("05","ТОЧКА "+s.points.length,"<b>"+escHtml(s.prompt)+"</b>");keyboard=kb(back(s));}
  else if(s.step==="multiresult"){text=screen("06","ПРОГРАММА ГОТОВА","<pre>"+escHtml(s.code)+"</pre>");keyboard=kb([[btn("Добавить точку","addpoint")],[btn("Новая программа","restart")]]);}
  else if(s.step==="table"){text=screen("02","ВЫРАВНИВАНИЕ СТОЛА","<b>"+escHtml(s.prompt)+"</b>");keyboard=kb(back(s));}
  else if(s.step==="tableResult"){text=screen("03","РЕЗУЛЬТАТ ВЫРАВНИВАНИЯ","<b>"+escHtml(s.prompt)+"</b>");keyboard=kb([[btn("Новое измерение","table:restart")],...back(s)]);}
  if(editMsg)await edit(chat,editMsg,text,keyboard);else await say(chat,text,keyboard);
}
async function start(chat,s,env){s={step:"home",flow:"single",points:[],machine:null,op:"Z",wcs:"G54"};await stateSet(chat,s,env);await askNext(chat,s,env);}
function stepSingle(s){if(needValue(s.machine,s.op))s.step="value";else if(needDir(s.machine,s.op))s.step="value";else if(needDepth(s.op))s.step="depth";else s.step="result";}
function buildSingle(s){const raw=needValue(s.machine,s.op)?num(s.val):null,v=raw===null?null:Math.abs(raw),d=needDepth(s.op)?Math.abs(num(s.depth)):null;const signed=v===null?null:(needDir(s.machine,s.op)?(s.neg?-v:v):(s.neg||raw<0?-v:v));s.code=singleCode(s.machine,s.op,wNumOf(s.wcs),signed,!!s.neg,d);s.step="result";}
function multiBuild(s){const t=s.t,w=wNumOf(s.wcs),m=s.machine;const names={Z:"Z",X:"X",Y:"Y",D:"D VNUTR","D-":"D NARUZH",M4X:"PAZ X",M4Y:"PAZ Y",M5X:"VYSTUP X",M5Y:"VYSTUP Y"},zero={Z:"ZERO Z PLOSKOST",X:"ZERO X TOREC",Y:"ZERO Y TOREC",D:"ZERO VNUTRENNIJ DIAMETR","D-":"ZERO NARUZHNIJ DIAMETR",M4X:"PAZ X",M4Y:"PAZ Y",M5X:"VYSTUP X",M5Y:"VYSTUP Y"};let kinds=[];for(const p of s.points)if(!kinds.includes(names[p.op]))kinds.push(names[p.op]);let comment="OBNULENIE";for(let i=0;i<kinds.length;i++){const c=comment+(i?", ":" ")+kinds[i];if(c.length>60){comment+=" ...";break;}comment=c;}
 const safe0=num(s.points[0].safe);if(safe0===null)throw Error("Точка 1: укажите безопасную Z");const lines=["T"+t+"M06;","("+comment+");","",s.wcs+"G0G90;","G43Z"+dot(safe0)+"H"+t+";"];
 for(let i=0;i<s.points.length;i++){const p=s.points[i],n="Точка "+(i+1)+": ",err=validate(m,p.op,p);if(err)throw Error(n+err);const diam=isDiam(p.op),cycle=isCycle(p.op),xn=num(p.x),yn=num(p.y);let x=Math.abs(xn||0),y=Math.abs(yn||0);if(p.xNeg||(xn!==null&&xn<0))x=-x;if(p.yNeg||(yn!==null&&yn<0))y=-y;const v=needValue(m,p.op)?num(p.val):null,val=v===null?null:Math.abs(v),signed=val===null?null:(needDir(m,p.op)?(p.neg?-val:val):(p.neg||v<0?-val:val)),depth=needDepth(p.op)?Math.abs(num(p.depth)):null,app=num(p.app),feed=num(p.feed),safe=num(p.safe),z0=num(p.start);if(app===null)throw Error(n+"укажите Z подхода");if(feed===null||feed<=0)throw Error(n+"подача должна быть больше 0");if(safe===null)throw Error(n+"укажите безопасную Z");if(z0===null)throw Error(n+"укажите Z опускания");const z=(p.startNeg||z0<0)?-Math.abs(z0):Math.abs(z0);if(!(app>z))throw Error(n+"Z подхода должна быть выше Z опускания");let probe;if(m==="haas")probe=haasLine(p.op,w,(diam||cycle)?val:signed,depth)+";";else if(m==="renishaw")probe=renLine(p.op,w,p.neg,val,depth);else if(cycle)probe=hexCycleLine(p.op,w,val,depth);else probe="G65 P9103 A91 W"+w+" "+hexTokens(p.op,signed,depth).join(" ")+";";lines.push("X"+dot(x)+"Y"+dot(y)+";","Z"+dot(app)+";","G1Z"+dot(z)+"F"+dot(feed)+";",probe,"G0Z"+dot(safe)+";","("+zero[p.op]+");");}lines.push("M0;");return lines.join("\n");}
async function handleText(chat,text,s,env){if(text==="/start"||text==="/menu"){await start(chat,s,env);return;}if(text==="/cancel"){await start(chat,s,env);return;}
 if(s.step==="value"){const v=num(text);if(needValue(s.machine,s.op)&&v===null){await say(chat,"Введите корректное число (можно с запятой).");return;}s.val=String(v??"");if(needDir(s.machine,s.op)&&!fixedNeg(s.machine,s.op)){const e=validate(s.machine,s.op,s);if(e){await say(chat,e);return;}s.step="direction";await stateSet(chat,s,env);await askNext(chat,s,env);return;}s.neg=fixedNeg(s.machine,s.op)||(v!==null&&v<0);if(needDepth(s.op))s.step="depth";else{const e=validate(s.machine,s.op,s);if(e){await say(chat,e);return;}buildSingle(s);} }
 else if(s.step==="depth"){const v=num(text);if(v===null||Math.abs(v)===0){await say(chat,"Отпуск зонда должен быть больше нуля.");return;}s.depth=String(Math.abs(v));const e=validate(s.machine,s.op,s);if(e){await say(chat,e);return;}buildSingle(s);}
 else if(s.step==="pointfield"){const v=num(text);if(v===null){await say(chat,"Введите корректное число.");return;}const p=s.points[s.points.length-1],f=(s.fields||[]).concat(["x","y","app","start","feed","safe"])[s.fieldIndex];p[f]=String(v);s.fieldIndex++;await nextPointField(chat,s,env);return;}
 else if(s.step==="table"){const v=num(text);if(v===null){await say(chat,"Введите корректное число.");return;}s.table[s.fieldIndex]=v;s.fieldIndex++;if(s.fieldIndex<4){s.prompt=["Точка 1 — X, мм","Точка 1 — Z, мм","Точка 2 — X, мм","Точка 2 — Z, мм"][s.fieldIndex];await stateSet(chat,s,env);await askNext(chat,s,env);return;}const [x1,z1,x2,z2]=s.table,dx=x2-x1,dz=z2-z1;if(Math.abs(dx)<10){s.table=[];s.fieldIndex=0;s.prompt="Точки слишком близко по X (меньше 10 мм). Начните измерение заново. Точка 1 — X, мм";}else{const ang=Math.atan2(dx<0?-dz:dz,Math.abs(dx))*180/Math.PI,fix=-ang,absR=Math.round(Math.abs(fix)*1000)/1000,dir=fix*1>=0?"B+":"B−",full=dir==="B+"?absR:Math.round((360-absR)*1000)/1000,aa=Math.abs(fix),dg=Math.floor(aa),mf=(aa-dg)*60,mi=Math.floor(mf),sec=(mf-mi)*60,dms=dg+"° "+mi+"' "+sec.toFixed(1)+'"';s.prompt=(absR===0?"Стол уже параллелен оси X":"Поверни стол по "+dir+" на "+absR.toFixed(3)+"° ("+full.toFixed(3)+")")+"\n"+dms+" · ΔX "+dx.toFixed(3)+" · ΔZ "+dz.toFixed(3)+" · наклон "+ang.toFixed(3)+"°";s.step="tableResult";}if(s.step!=="tableResult")s.step="table";await stateSet(chat,s,env);await askNext(chat,s,env);return;}
 else {await say(chat,"Используйте кнопки для продолжения или /start для начала.");return;}
 await stateSet(chat,s,env);await askNext(chat,s,env);
}
async function nextPointField(chat,s,env){const p=s.points[s.points.length-1],base=s.fields||[];if(needDir(s.machine,s.op)&&!fixedNeg(s.machine,s.op)&&!p._dirSet&&s.fieldIndex===(base.includes("val")?1:0)){s.step="pointdir";await stateSet(chat,s,env);await askNext(chat,s,env);return;}const fields=base.concat(["x","y","app","start","feed","safe"]);if(s.fieldIndex>=fields.length){try{s.code=multiBuild(s);s.step="multiresult";}catch(e){s.step="pointfield";s.prompt=e.message;}await stateSet(chat,s,env);await askNext(chat,s,env);return;}const f=fields[s.fieldIndex];s.prompt=({val:opPrompt(s)+"\nВведите значение:",depth:(s.op==="D-"?"Отпуск зонда за деталь":"Отпуск зонда за край")+" (мм), больше нуля",x:"X координата точки, мм",y:"Y координата точки, мм",app:"Z подхода, мм",start:"Z опускания, мм",feed:"Подача F, мм/мин",safe:"Безопасная Z, мм"})[f];await stateSet(chat,s,env);await askNext(chat,s,env);}
async function callback(chat,msg,data,s,env){if(data==="restart"){await start(chat,s,env);return;}if(data==="back"){const map={machine:"home",op:"machine",wcs:"op",value:"wcs",direction:needValue(s.machine,s.op)?"value":"op",depth:"value",result:needDir(s.machine,s.op)&&!fixedNeg(s.machine,s.op)?"direction":needValue(s.machine,s.op)?"value":"op",probe:"machine",multihead:"probe",pointop:"multihead",pointdir:"pointop",pointfield:"pointop",multiresult:"pointfield",table:"home",tableResult:"home"};s.step=map[s.step]||"home";await stateSet(chat,s,env);await askNext(chat,s,env,msg);return;}
 if(data==="table:restart"){s.table=[];s.fieldIndex=0;s.prompt="Точка 1 — X, мм";s.step="table";await stateSet(chat,s,env);await askNext(chat,s,env,msg);return;}
  if(data.startsWith("flow:")){s.flow=data.slice(5);s.step=s.flow==="table"?"table": "machine";if(s.flow==="table"){s.table=[];s.fieldIndex=0;s.prompt="Точка 1 — X, мм";}await stateSet(chat,s,env);await askNext(chat,s,env,msg);return;}
 if(data.startsWith("machine:")){s.machine=data.slice(8);s.step=s.flow==="multi"?"probe":"wcs";await stateSet(chat,s,env);await askNext(chat,s,env,msg);return;}
 if(data.startsWith("probe:")){s.t=data.slice(6);s.step="multihead";await stateSet(chat,s,env);await askNext(chat,s,env,msg);return;}
 if(data.startsWith("wcs:")){s.wcs=data.slice(4);if(!validWcs(s.machine,s.wcs))s.wcs="G54";if(s.flow==="multi"){s.points=[];s.step="pointop";}else{s.step="op";}await stateSet(chat,s,env);await askNext(chat,s,env,msg);return;}
 if(data.startsWith("op:")){s.op=data.slice(3);s.val="";s.depth="";s.neg=fixedNeg(s.machine,s.op);if(s.flow==="multi"){const prev=s.points[s.points.length-1]||{};s.points.push({op:s.op,val:"",neg:s.neg,depth:"10",x:"0",y:"0",xNeg:false,yNeg:false,app:prev.app??"50",start:prev.start??"5",startNeg:prev.startNeg??false,feed:prev.feed??"500",safe:prev.safe??"200"});s.fields=[];if(needValue(s.machine,s.op))s.fields.push("val");if(needDepth(s.op))s.fields.push("depth");s.fieldIndex=0;if(!needValue(s.machine,s.op)&&needDir(s.machine,s.op)){s.step="pointdir";}else{s.step="pointfield";await nextPointField(chat,s,env);return;}}else{if(needValue(s.machine,s.op))s.step="value";else if(needDir(s.machine,s.op))s.step="direction";else if(needDepth(s.op))s.step="depth";else buildSingle(s);}await stateSet(chat,s,env);await askNext(chat,s,env,msg);return;}
 if(data.startsWith("dir:")){s.neg=data.endsWith("1");if(s.step==="direction"||(s.step==="value"&&!needValue(s.machine,s.op))){if(needDepth(s.op))s.step="depth";else{const e=validate(s.machine,s.op,s);if(e){await say(chat,e);return;}buildSingle(s);}}else if(s.step==="pointdir"){const p=s.points[s.points.length-1];p.neg=s.neg;p._dirSet=true;s.step="pointfield";await nextPointField(chat,s,env);return;}await stateSet(chat,s,env);await askNext(chat,s,env,msg);return;}
 if(data==="addpoint"){s.step="pointop";await stateSet(chat,s,env);await askNext(chat,s,env,msg);return;}
 if(data==="copy"){await say(chat,"Код отображается выше. Нажмите и удерживайте сообщение, чтобы скопировать.");return;}
}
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
if(req.method==="GET")return new Response("CNC Helper bot webhook is running");if(req.method!=="POST")return new Response("Method not allowed",{status:405});if(req.headers.get("X-Telegram-Bot-Api-Secret-Token")!==env.WEBHOOK_SECRET)return new Response("Forbidden",{status:403});let update;try{update=await req.json();}catch{return new Response("Bad Request",{status:400});}const msg=update.message,cb=update.callback_query,chat=msg?.chat?.id??cb?.message?.chat?.id;if(!chat)return new Response("ok");let s=await stateGet(chat,env);try{if(cb){await tg("answerCallbackQuery",{callback_query_id:cb.id});await callback(chat,cb.message.message_id,cb.data,s,env);}else if(msg?.text){await handleText(chat,msg.text,s,env);}}catch(e){await say(chat,"Ошибка: "+(e?.message||"не удалось обработать запрос"));}return new Response("ok");}};
