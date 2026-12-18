type AnyRecord = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const STORAGE_KEY = "life-rpg-demo-state-v2";
const now = () => new Date().toISOString();
const id = () => `demo-${Math.random().toString(36).slice(2, 10)}`;
function recordEvent(s:AnyRecord,type:string,aggregateId:string,payload:AnyRecord={},occurredAt=now()) { const event={id:id(),type,aggregate_id:aggregateId,schema_version:1,payload,occurred_at:occurredAt};s.events ||= [];s.events.unshift(event);return event; }
const activitySnapshot=(item:AnyRecord)=>({title:item.title,life_area:item.life_area,note:item.note,duration_minutes:item.duration_minutes,occurred_at:item.occurred_at});

function localDateKey(value:Date,timezone:string) {
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(value);
  const part=(type:string)=>parts.find((item)=>item.type===type)?.value||"";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
function shiftLocalDate(value:string,days:number) {
  const [year,month,day]=value.split("-").map(Number);
  const date=new Date(Date.UTC(year,month-1,day+days));
  return date.toISOString().slice(0,10);
}
function localMidnight(dateKey:string,timezone:string) {
  const [year,month,day]=dateKey.split("-").map(Number);
  const target=Date.UTC(year,month-1,day);
  let guess=target;
  for(let i=0;i<4;i++) {
    const parts=new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(new Date(guess));
    const part=(type:string)=>Number(parts.find((item)=>item.type===type)?.value||0);
    const represented=Date.UTC(part("year"),part("month")-1,part("day"),part("hour"),part("minute"),part("second"));
    guess+=target-represented;
  }
  return new Date(guess).toISOString();
}
function reconcileDaily(s:AnyRecord,instant=new Date()) {
  const timezone=s.player.timezone||"UTC",today=localDateKey(instant,timezone);
  const definitions=new Map<string,AnyRecord>();
  for(const mission of s.missions) if(mission.type==="daily"&&!mission.definition_archived&&!mission.definition?.is_archived) definitions.set(mission.definition_id,mission);
  for(const [definitionId,latest] of definitions) {
    let previous=latest;
    let lastDate=latest.local_date||localDateKey(new Date(latest.created_at||instant),timezone);
    if(lastDate>today) continue;
    while(lastDate<today) {
      const nextDate=shiftLocalDate(lastDate,1),expired=nextDate<today;
      if(["available","in_progress"].includes(previous.status)){previous.status="expired";recordEvent(s,"mission.expired",previous.id,{local_date:previous.local_date,timezone,recurring:true},instant.toISOString());}
      const occurrenceId=id(),createdAt=localMidnight(nextDate,timezone);
      const occurrence={...latest,id:occurrenceId,definition_id:definitionId,definition:{...latest.definition},status:expired?"expired":"available",created_at:createdAt,started_at:null,completed_at:null,local_date:nextDate,timezone,due_at:localMidnight(shiftLocalDate(nextDate,1),timezone),subtasks:(latest.subtasks||[]).map((item:AnyRecord)=>({...item,id:id(),completed:false}))};
      s.missions.unshift(occurrence);
      recordEvent(s,expired?"mission.expired":"mission.created",occurrenceId,{definition_id:definitionId,local_date:nextDate,timezone,recurring:true,backfilled:expired},createdAt);
      lastDate=nextDate;
      previous=occurrence;
    }
    const current=previous;
    if(current&&current.local_date===today&&current.status!=="completed"&&current.status!=="cancelled"&&current.status!=="expired") current.due_at=localMidnight(shiftLocalDate(today,1),timezone);
  }
}

function seed(): AnyRecord {
  const missions = [
    ["main-1","Выстроить личную систему управления","career","main","in_progress",25.7617,-80.1918,100,"Продумать основные привычки, цели и еженедельный обзор."],
    ["side-1","Исследовать новое место в городе","personal","side","available",25.7743,-80.1937,25,"Выбрать новый маршрут и отметить одно интересное место."],
    ["daily-1","Двигаться не менее 30 минут","fitness","daily","available",25.7825,-80.2102,10,"Подойдёт прогулка, пробежка или тренировка."],
    ["challenge-1","Завершить важный этап проекта","business","challenge","available",25.7892,-80.2051,50,"Выбери конкретный результат и доведи его до конца."],
    ["main-2","Читать и делать заметки 20 минут","education","main","completed",25.7681,-80.1854,100,"Зафиксировать три полезные мысли."]
  ].map(([mid,title,area,type,status,lat,lng,xp,description]) => ({
    id:mid, definition_id:mid, definition_archived:false, definition_version:1,
    definition:{title,description,life_area:area,difficulty:"normal",requires_all_subtasks:false,is_archived:false,version:1,location_latitude:lat,location_longitude:lng},
    location_latitude:lat,location_longitude:lng,requires_all_subtasks:false,title,description,type,
    life_area:area,difficulty:"normal",status,xp_award:xp,created_at:now(),
    started_at:status==="in_progress"?now():null,completed_at:status==="completed"?now():null,
    local_date:new Date().toISOString().slice(0,10),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||"Europe/Amsterdam",
    due_at:type==="daily"?new Date(Date.now()+8*3600000).toISOString():null,subtasks:[]
  }));
  return {
    player:{id:"demo-player",login:"demo",display_name:"Игрок",timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||"Europe/Amsterdam",locale:"ru-RU"},
    missions, activities:[{id:"activity-1",title:"Утренняя прогулка",life_area:"fitness",note:"Прогулка вдоль набережной.",duration_minutes:35,occurred_at:now(),updated_at:now(),version:1,deleted_at:null}],
    deleted:[], events:[], ledger:[{id:"xp-1",amount:100,kind:"award",reason:"Читать и делать заметки 20 минут",correction_of_id:null,source_event_id:"event-1",created_at:now(),remaining_award:100}]
  };
}
const achievementDefinitions = [
["first_mission","Первый шаг","Заверши первую миссию.","missions","missions",1],["missions_5","Вошёл во вкус","Заверши 5 миссий.","missions","missions",5],["missions_10","На дистанции","Заверши 10 миссий.","missions","missions",10],["missions_25","Постоянство","Заверши 25 миссий.","missions","missions",25],["xp_100","Первая сотня","Заработай 100 XP.","progress","xp",100],["xp_500","Набирая темп","Заработай 500 XP.","progress","xp",500],["xp_1000","Тысяча опыта","Заработай 1 000 XP.","progress","xp",1000],["areas_3","Широкий взгляд","Выполни миссии в 3 сферах жизни.","exploration","areas",3],["areas_5","Баланс","Выполни миссии в 5 сферах жизни.","exploration","areas",5],["first_activity","Жизнь в движении","Добавь первую запись в журнал.","journal","activities",1],["activities_10","Летопись","Добавь 10 записей в журнал.","journal","activities",10],
] as const;
function demoAchievements(s:AnyRecord) {
 const done=s.missions.filter((m:AnyRecord)=>m.status==="completed");
 const p={missions:done.length,xp:Math.max(0,s.ledger.reduce((n:number,x:AnyRecord)=>n+x.amount,0)),areas:new Set(done.map((m:AnyRecord)=>m.life_area)).size,activities:s.activities.filter((x:AnyRecord)=>!x.deleted_at).length};
 const unlocked=s.achievementUnlocks||(s.achievementUnlocks={});
 return achievementDefinitions.map(([key,title,description,category,metric,target])=>{if(p[metric]>=target&&!unlocked[key])unlocked[key]=now();return {key,title,description,category,metric,target,progress:Math.min(p[metric],target),unlocked:Boolean(unlocked[key]),unlocked_at:unlocked[key]||null};});
}
function state(): AnyRecord {
  if (typeof window === "undefined") return seed();
  try {
    const raw=window.localStorage.getItem(STORAGE_KEY);
    if(raw) { const restored=JSON.parse(raw) as AnyRecord; restored.player.locale=restored.player.locale==="en-US"?"en-US":"ru-RU"; restored.events ||= []; return restored; }
  } catch {}
  const initial=seed(); save(initial); return initial;
}
function save(value:AnyRecord) { if(typeof window!=="undefined") window.localStorage.setItem(STORAGE_KEY,JSON.stringify(value)); }
function paginated(items: AnyRecord[], url: URL) {
  const requestedLimit = Number(url.searchParams.get("limit") || 100);
  const requestedOffset = Number(url.searchParams.get("offset") || 0);
  const limit = Number.isFinite(requestedLimit) ? Math.min(200, Math.max(1, requestedLimit)) : 100;
  const offset = Number.isFinite(requestedOffset) ? Math.max(0, requestedOffset) : 0;
  return { items: items.slice(offset, offset + limit), total_count: items.length, has_more: offset + limit < items.length, limit, offset };
}
function features(s:AnyRecord) {
  return s.missions.filter((m:AnyRecord)=>m.location_latitude!==null&&m.location_longitude!==null).map((m:AnyRecord)=>({
    type:"Feature",id:m.id,geometry:{type:"Point",coordinates:[m.location_longitude,m.location_latitude]},
    properties:{title:m.title,mission_type:m.type,status:m.status,life_area:m.life_area,description:m.description,difficulty:m.difficulty,xp_award:m.xp_award,due_at:m.due_at}
  }));
}
function overview(s:AnyRecord) {
  const xp=s.ledger.reduce((sum:number,item:AnyRecord)=>sum+item.amount,0);
  const level=Math.floor(xp/100)+1, inLevel=xp%100;
  return {player:{level,xp,xp_in_level:inLevel,xp_to_next_level:100-inLevel},active_missions:s.missions.filter((m:AnyRecord)=>["available","in_progress"].includes(m.status)).length,completed_missions:s.missions.filter((m:AnyRecord)=>m.status==="completed").length};
}
export function isDemoMode() {
  if (typeof window !== "undefined") {
    const override = (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__;
    if (typeof override === "boolean") return override;
  }
  return process.env.NEXT_PUBLIC_DEMO_MODE === "true";
}
export async function demoApi<T=unknown>(path:string,init:RequestInit={}):Promise<T> {
  const s=state(), method=(init.method||"GET").toUpperCase(), url=new URL(path,"https://demo.local"), p=url.pathname;
  reconcileDaily(s);
  let result:unknown;
  if(p.endsWith("/auth/me")&&method==="PATCH") {
    const body=JSON.parse(String(init.body||"{}")) as AnyRecord;
    if(!String(body.display_name||"").trim()) throw new Error("Укажи имя игрока.");
    if(!body.timezone||!Intl.DateTimeFormat(undefined,{timeZone:body.timezone}).resolvedOptions().timeZone) throw new Error("Укажи корректный часовой пояс.");
    if(!["ru-RU","en-US"].includes(body.locale)) throw new Error("Unsupported language.");
    Object.assign(s.player,{display_name:String(body.display_name).trim(),timezone:body.timezone,locale:body.locale});result=s.player;
  } else if(p.endsWith("/auth/me")) result=s.player;
  else if(p.endsWith("/auth/login")||p.endsWith("/auth/bootstrap")) result=s.player;
  else if(p.endsWith("/auth/logout")) result=undefined;
  else if(p.endsWith("/missions")&&method==="GET") { const limit=Math.min(200,Math.max(1,Number(url.searchParams.get("limit")||100))),offset=Math.max(0,Number(url.searchParams.get("offset")||0));result={items:s.missions.slice(offset,offset+limit),total_count:s.missions.length,has_more:offset+limit<s.missions.length,limit,offset}; }
  else if(p.endsWith("/game/overview")) result=overview(s);
  else if(p.endsWith("/game/achievements")) { const items=demoAchievements(s); result={items,unlocked_count:items.filter((x)=>x.unlocked).length,total_count:items.length}; }
  else if(p.endsWith("/game/events")) result=paginated(s.events||[],url);
  else if(p.endsWith("/game/analytics")) {
    const days=Math.min(90,Math.max(7,Number(url.searchParams.get("days")||30)));
    const timezone=s.player.timezone||"UTC",instant=Date.now();
    const dateKey=(value:string)=>{const parts=new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(value));const part=(type:string)=>parts.find((item)=>item.type===type)?.value||"";return `${part("year")}-${part("month")}-${part("day")}`;};
    const todayKey=dateKey(new Date(instant).toISOString()),[year,month,day]=todayKey.split("-").map(Number);
    const firstUtc=Date.UTC(year,month-1,day-days+1);
    const daily=Array.from({length:days},(_,index)=>{const d=new Date(firstUtc+index*86400000);return {date:d.toISOString().slice(0,10),completed_missions:0,xp_awarded:0,xp_corrections:0,activities:0,activity_minutes:0};});
    const byDate=new Map(daily.map((row)=>[row.date,row]));
    const areas=new Map<string,{life_area:string;completed_missions:number;xp_awarded:number}>(),types=new Map<string,number>();
    const completed=s.missions.filter((m:AnyRecord)=>m.status==="completed"&&m.completed_at&&new Date(m.completed_at).getTime()<=instant).filter((m:AnyRecord)=>byDate.has(dateKey(m.completed_at)));
    for(const m of completed){const row=byDate.get(dateKey(m.completed_at));if(row)row.completed_missions+=1;const a=areas.get(m.life_area)||{life_area:m.life_area,completed_missions:0,xp_awarded:0};a.completed_missions+=1;a.xp_awarded+=m.xp_award;areas.set(m.life_area,a);types.set(m.type,(types.get(m.type)||0)+1);}
    let awarded=0,corrections=0;for(const tx of s.ledger){if(new Date(tx.created_at).getTime()>instant)continue;const row=byDate.get(dateKey(tx.created_at));if(!row)continue;if(tx.kind==="award"&&tx.amount>0){awarded+=tx.amount;row.xp_awarded+=tx.amount;}else if(tx.kind==="correction"&&tx.amount<0){corrections+=Math.abs(tx.amount);row.xp_corrections+=Math.abs(tx.amount);}}
    let minutes=0;const recent=s.activities.filter((item:AnyRecord)=>!item.deleted_at&&new Date(item.occurred_at).getTime()<=instant&&byDate.has(dateKey(item.occurred_at)));for(const item of recent){const row=byDate.get(dateKey(item.occurred_at));if(row){row.activities+=1;row.activity_minutes+=item.duration_minutes||0;minutes+=item.duration_minutes||0;}}
    result={days,timezone,from:daily[0].date,to:daily[daily.length-1].date,summary:{completed_missions:completed.length,xp_awarded:awarded,xp_corrections:corrections,net_xp:awarded-corrections,activities:recent.length,activity_minutes:minutes,active_missions:s.missions.filter((m:AnyRecord)=>["available","in_progress"].includes(m.status)).length},daily,by_area:[...areas.values()].sort((a,b)=>b.completed_missions-a.completed_missions),by_type:[...types.entries()].map(([mission_type,completed_missions])=>({mission_type,completed_missions}))};
  }

  else if(p.endsWith("/activities/deleted")) result=paginated(s.deleted,url);
  else if(p.endsWith("/activities")&&method==="GET") result=paginated(s.activities,url);
  else if(p.endsWith("/game/xp-transactions")) result=paginated(s.ledger,url);
  else if(p.endsWith("/map/features")) {
    const params=url.searchParams;
    const query=(params.get("q")||"").trim().toLocaleLowerCase("ru-RU");
    let items=features(s);
    if(query) items=items.filter((feature:AnyRecord)=>`${feature.properties.title} ${feature.properties.life_area} ${feature.properties.description||""}`.toLocaleLowerCase("ru-RU").includes(query));
    const west=Number(params.get("west")),east=Number(params.get("east")),south=Number(params.get("south")),north=Number(params.get("north"));
    if(!query && ["west","east","south","north"].every((key)=>params.has(key)) && [west,east,south,north].every(Number.isFinite)) {
      items=items.filter((feature:AnyRecord)=>{const [lng,lat]=feature.geometry.coordinates;const inLng=west<=east?lng>=west&&lng<=east:lng>=west||lng<=east;return inLng&&lat>=south&&lat<=north;});
    }
    const limit=Math.min(2000,Math.max(1,Number(params.get("limit")||2000))),offset=Math.max(0,Number(params.get("offset")||0));
    result={type:"FeatureCollection",features:items.slice(offset,offset+limit),meta:{limit,offset,has_more:offset+limit<items.length}};
  }
  else if(p.endsWith("/missions")&&method==="POST") {
    const body=JSON.parse(String(init.body||"{}")) as AnyRecord;
    const mission={id:id(),definition_id:id(),definition_archived:false,definition_version:1,definition:{title:body.title,description:body.description??null,life_area:body.life_area||"personal",difficulty:body.difficulty||"normal",requires_all_subtasks:!!body.requires_all_subtasks,is_archived:false,version:1,location_latitude:body.location_latitude??null,location_longitude:body.location_longitude??null},location_latitude:body.location_latitude??null,location_longitude:body.location_longitude??null,requires_all_subtasks:!!body.requires_all_subtasks,title:body.title,description:body.description??null,type:body.mission_type||"side",life_area:body.life_area||"personal",difficulty:body.difficulty||"normal",status:"available",xp_award:body.mission_type==="main"?100:body.mission_type==="daily"?10:body.mission_type==="challenge"?50:25,created_at:now(),started_at:null,completed_at:null,local_date:localDateKey(new Date(),s.player.timezone||"UTC"),timezone:s.player.timezone,due_at:(body.mission_type||"side")==="daily"?localMidnight(shiftLocalDate(localDateKey(new Date(),s.player.timezone||"UTC"),1),s.player.timezone||"UTC"):null,subtasks:(body.subtasks||[]).map((x:AnyRecord)=>({...x,id:id(),completed:false}))};
    s.missions.unshift(mission);recordEvent(s,"mission.created",mission.id,{definition_id:mission.definition_id});result=mission;
  } else if(p.includes("/missions/")&&p.endsWith("/start")) {
    const m=s.missions.find((x:AnyRecord)=>p.includes(x.id));
    if(!m) throw new Error("Миссия не найдена.");
    if(m.status==="available"){m.status="in_progress";m.started_at=now();recordEvent(s,"mission.started",m.id,{},m.started_at);}
    else if(m.status!=="in_progress") throw new Error("Нельзя начать миссию в её текущем состоянии.");
    result=m;
  } else if(p.includes("/missions/")&&p.includes("/subtasks/")&&p.endsWith("/complete")) {
    const m=s.missions.find((x:AnyRecord)=>p.includes(x.id));
    if(!m) throw new Error("Миссия не найдена.");
    if(!["available","in_progress"].includes(m.status)) throw new Error("Подзадачи этой миссии заблокированы.");
    const subtaskId=p.split("/subtasks/")[1]?.split("/")[0];
    const subtask=m.subtasks.find((x:AnyRecord)=>x.id===subtaskId);
    if(!subtask) throw new Error("Подзадача не найдена.");
    if(!subtask.completed) subtask.completed=true;
    result=m;
  } else if(p.includes("/missions/")&&p.endsWith("/complete")) {
    const m=s.missions.find((x:AnyRecord)=>p.includes(x.id));
    if(!m) throw new Error("Миссия не найдена.");
    if(!["available","in_progress"].includes(m.status)) throw new Error("Можно выполнить только доступную или активную миссию.");
    const incomplete=m.subtasks.some((x:AnyRecord)=>m.requires_all_subtasks?!x.completed:x.required&&!x.completed);
    if(incomplete) throw new Error("Сначала выполни обязательные подзадачи.");
    m.status="completed";
    m.completed_at=now();
    if(!m.started_at) m.started_at=m.completed_at;
    const completionEvent=recordEvent(s,"mission.completed",m.id,{xp_awarded:m.xp_award},m.completed_at);
    s.ledger.unshift({id:id(),amount:m.xp_award,kind:"award",reason:m.title,correction_of_id:null,source_event_id:completionEvent.id,created_at:m.completed_at,remaining_award:m.xp_award});
    result=m;
  } else if(p.includes("/missions/")&&p.endsWith("/cancel")) {
    const m=s.missions.find((x:AnyRecord)=>p.includes(x.id));
    if(!m) throw new Error("Миссия не найдена.");
    if(!["available","in_progress"].includes(m.status)) throw new Error("Нельзя отменить миссию в её текущем состоянии.");
    m.status="cancelled";
    recordEvent(s,"mission.cancelled",m.id);
    result=m;
  } else if(p.startsWith("/api/v1/activities/")&&p.endsWith("/restore")&&method==="POST") {
    const activityId=p.split("/").at(-2);
    const item=s.activities.find((x:AnyRecord)=>x.id===activityId)||s.deleted.find((x:AnyRecord)=>x.id===activityId);
    if(!item) throw new Error("Запись не найдена.");
    if(item.deleted_at===null){result={id:item.id,deleted:false,already_restored:true};}
    else {const before=activitySnapshot(item);item.deleted_at=null;item.updated_at=now();item.version=(item.version||1)+1;s.deleted=s.deleted.filter((x:AnyRecord)=>x.id!==item.id);s.activities.unshift(item);recordEvent(s,"activity.restored",item.id,{before,after:activitySnapshot(item),version:item.version},item.updated_at);result=item;}
  } else if(p==="/api/v1/activities"&&method==="POST") {
    const b=JSON.parse(String(init.body||"{}")) as AnyRecord;
    const title=String(b.title||"").trim(),area=String(b.life_area||"").trim().toLowerCase();
    if(!title||title.length>160||!area||area.length>32) throw new Error("Укажи корректное название и сферу жизни.");
    if(b.duration_minutes!==undefined&&b.duration_minutes!==null&&(!Number.isInteger(b.duration_minutes)||b.duration_minutes<0||b.duration_minutes>1440)) throw new Error("Длительность должна быть от 0 до 1440 минут.");
    const item={id:id(),title,life_area:area,note:b.note??null,duration_minutes:b.duration_minutes??null,occurred_at:b.occurred_at||now(),updated_at:now(),version:1,deleted_at:null};s.activities.unshift(item);recordEvent(s,"activity.created",item.id,{after:activitySnapshot(item),version:item.version},item.updated_at);result=item;
  } else if(p.startsWith("/api/v1/activities/")&&method==="DELETE") {
    const activityId=p.split("/").at(-1);
    const item=s.activities.find((x:AnyRecord)=>x.id===activityId)||s.deleted.find((x:AnyRecord)=>x.id===activityId);
    if(!item) throw new Error("Запись не найдена.");
    if(item.deleted_at!==null){result={id:item.id,deleted:true,already_deleted:true};}
    else {const timestamp=now(),before=activitySnapshot(item);item.deleted_at=timestamp;item.updated_at=timestamp;item.version=(item.version||1)+1;s.activities=s.activities.filter((x:AnyRecord)=>x.id!==item.id);s.deleted.unshift(item);recordEvent(s,"activity.deleted",item.id,{before,version:item.version},timestamp);result={id:item.id,deleted:true,already_deleted:false};}
  } else if(p.startsWith("/api/v1/activities/")&&method==="PATCH") {
    const activityId=p.split("/").at(-1),item=s.activities.find((x:AnyRecord)=>x.id===activityId);
    if(!item) {if(s.deleted.some((x:AnyRecord)=>x.id===activityId)) throw new Error("Удалённые записи нельзя редактировать.");throw new Error("Запись не найдена.");}
    const b=JSON.parse(String(init.body||"{}")) as AnyRecord,keys=Object.keys(b),before=activitySnapshot(item);
    if(!keys.length) throw new Error("Необходимо изменить хотя бы одно поле.");
    if("title" in b){const title=String(b.title||"").trim();if(!title||title.length>160)throw new Error("Название записи не может быть пустым.");item.title=title;}
    if("life_area" in b){const area=String(b.life_area||"").trim().toLowerCase();if(!area||area.length>32)throw new Error("Укажи корректную сферу жизни.");item.life_area=area;}
    if("note" in b){if(b.note!==null&&typeof b.note!=="string")throw new Error("Некорректная заметка.");item.note=b.note;}
    if("duration_minutes" in b){if(b.duration_minutes!==null&&(!Number.isInteger(b.duration_minutes)||b.duration_minutes<0||b.duration_minutes>1440))throw new Error("Длительность должна быть от 0 до 1440 минут.");item.duration_minutes=b.duration_minutes;}
    if("occurred_at" in b){if(!b.occurred_at||Number.isNaN(Date.parse(b.occurred_at)))throw new Error("Укажи корректную дату записи.");item.occurred_at=b.occurred_at;}
    item.updated_at=now();item.version=(item.version||1)+1;recordEvent(s,"activity.updated",item.id,{before,after:activitySnapshot(item),version:item.version},item.updated_at);result=item;
  } else if(p.includes("/missions/definitions/")&&method==="PATCH") {
    const m=s.missions.find((x:AnyRecord)=>p.includes(x.definition_id));if(m){const b=JSON.parse(String(init.body||"{}"));Object.assign(m,b);Object.assign(m.definition,b);m.location_latitude=b.location_latitude??null;m.location_longitude=b.location_longitude??null;m.definition.location_latitude=m.location_latitude;m.definition.location_longitude=m.location_longitude;m.definition.version+=1;recordEvent(s,"mission.definition.updated",m.definition_id,{definition_version:m.definition.version,updated_occurrences:1,subtask_template_replaced:false});}result=m;
  } else if(p.includes("/missions/definitions/")&&method==="POST") {
    const m=s.missions.find((x:AnyRecord)=>p.includes(x.definition_id));if(m){m.definition_archived=true;m.definition.is_archived=true;recordEvent(s,"mission.definition.archived",m.definition_id,{definition_version:m.definition.version});}result=m;
  } else if(p.startsWith("/api/v1/game/xp-transactions/")&&p.endsWith("/corrections")&&method==="POST") {
    const transactionId=p.split("/").at(-2),headers=new Headers(init.headers),key=headers.get("Idempotency-Key")||"";
    if(!key||key.length>140) throw new Error("Требуется Idempotency-Key длиной не более 140 символов.");
    const b=JSON.parse(String(init.body||"{}")) as AnyRecord,amount=b.amount,reason=String(b.reason||"").trim();
    if(!Number.isInteger(amount)||amount<=0||amount>1_000_000) throw new Error("Укажи корректное количество XP для отмены.");
    if(reason.length<3||reason.length>500) throw new Error("Причина корректировки должна содержать от 3 до 500 символов.");
    const transactionKey=`correction:${key}`;
    const prior=s.ledger.find((x:AnyRecord)=>x.idempotency_key===transactionKey);
    if(prior){if(prior.correction_of_id!==transactionId)throw new Error("Ключ идемпотентности уже использован.");result={...prior,replayed:true};}
    else {
      const original=s.ledger.find((x:AnyRecord)=>x.id===transactionId);
      if(!original) throw new Error("Запись XP не найдена.");
      if(original.kind!=="award"||original.amount<=0||original.correction_of_id) throw new Error("Можно корректировать только исходные начисления XP.");
      const remaining=Number(original.remaining_award??original.amount);
      if(amount>remaining) throw new Error(`Корректировка превышает остаток начисления (${remaining} XP).`);
      original.remaining_award=remaining-amount;
      const correction={id:id(),amount:-amount,kind:"correction",reason,correction_of_id:original.id,source_event_id:id(),created_at:now(),idempotency_key:transactionKey};
      const correctionEvent=recordEvent(s,"xp.corrected",original.id,{original_transaction_id:original.id,original_amount:original.amount,correction_amount:-amount,reason});correction.source_event_id=correctionEvent.id;correction.created_at=correctionEvent.occurred_at;s.ledger.unshift(correction);result={...correction,replayed:false,original_amount:original.amount,remaining_award:original.remaining_award};
    }
  } else result={};
  save(s);
  return result as T;
}
