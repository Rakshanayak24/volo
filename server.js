const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 3000);
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const MIME = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.svg':'image/svg+xml', '.json':'application/json; charset=utf-8' };
const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const seed = () => ({
  site: { name:'Juniper & Grain', location:'Brooklyn · Site 01', timezone:'America/New_York' },
  checklists: [
    {id:'cl-open',title:'Opening · Front of house',category:'Daily opening',frequency:'Every day',owner:'Opening lead',createdAt:'2026-11-24T08:00:00.000Z',items:[{id:'i1',text:'Check entrance, floor and guest seating are clean and clear',done:true},{id:'i2',text:'Confirm hand-wash sink is stocked with soap and paper towels',done:true},{id:'i3',text:'Verify restrooms are clean and stocked',done:false},{id:'i4',text:'Record refrigerator temperature (target 1–4°C / 34–40°F)',done:false},{id:'i5',text:'Check exits are clear and the first-aid kit is accessible',done:false}]},
    {id:'cl-close',title:'Closing · Kitchen & equipment',category:'Daily closing',frequency:'Every day',owner:'Closing lead',createdAt:'2026-11-23T22:00:00.000Z',items:[{id:'i6',text:'Log walk-in cooler temperature and check the door seal',done:true},{id:'i7',text:'Sanitize food-contact surfaces and label open ingredients',done:false},{id:'i8',text:'Switch off ovens and confirm gas valves are closed',done:false},{id:'i9',text:'Empty and clean coffee grounds drawer',done:false}]},
    {id:'cl-weekly',title:'Weekly · Safety walk-through',category:'Weekly inspection',frequency:'Every Monday',owner:'Site manager',createdAt:'2026-11-20T11:00:00.000Z',items:[{id:'i10',text:'Check fire extinguisher pressure gauge and inspection tag',done:false},{id:'i11',text:'Inspect emergency lighting and keep exit paths clear',done:false},{id:'i12',text:'Check under sinks for leaks and standing water',done:false},{id:'i13',text:'Inspect fridge gaskets and condenser vents for buildup',done:false}]}
  ],
  runs:[{id:'r-1',checklistId:'cl-open',checklistTitle:'Opening · Front of house',date:new Date().toISOString().slice(0,10),completed:2,total:5,status:'in_progress',owner:'Maya Chen',updatedAt:now()}],
  issues:[{id:'is-1',title:'Walk-in cooler reading at 5.8°C',area:'Kitchen · Walk-in',priority:'high',status:'open',reportedBy:'Maya Chen',reportedAt:new Date(Date.now()-86400000).toISOString(),note:'Above our 1–4°C operating range at opening. Moved dairy to the prep fridge and requested service.',checklistId:'cl-close'},{id:'is-2',title:'Loose handle on rear exit',area:'Back door',priority:'medium',status:'in_progress',reportedBy:'Jordan Lee',reportedAt:new Date(Date.now()-172800000).toISOString(),note:'Facilities vendor notified; follow up before Friday.',checklistId:null}],
  events:[{id:'ev-1',type:'issue',text:'Maya Chen logged a cooler temperature issue',time:new Date(Date.now()-86400000).toISOString()},{id:'ev-2',type:'check',text:'Opening · Front of house — 2 of 5 checks complete',time:now()}]
});
let db=seed();
const REDIS_URL=process.env.UPSTASH_REDIS_REST_URL||process.env.KV_REST_API_URL;
const REDIS_TOKEN=process.env.UPSTASH_REDIS_REST_TOKEN||process.env.KV_REST_API_TOKEN;
const REMOTE_STORE=Boolean(REDIS_URL&&REDIS_TOKEN);
if(Boolean(REDIS_URL)!==Boolean(REDIS_TOKEN))throw new Error('Set both UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.');
async function redisCommand(command){const response=await fetch(REDIS_URL,{method:'POST',headers:{authorization:`Bearer ${REDIS_TOKEN}`,'content-type':'application/json'},body:JSON.stringify(command)});if(!response.ok)throw new Error(`Redis request failed (${response.status})`);const result=await response.json();if(result.error)throw new Error(result.error);return result.result;}
async function save(){if(REMOTE_STORE){await redisCommand(['SET','sitesure:state',JSON.stringify(db)]);return;}const dir=path.dirname(DATA_FILE);fs.mkdirSync(dir,{recursive:true});const tmp=DATA_FILE+'.tmp';fs.writeFileSync(tmp,JSON.stringify(db,null,2));fs.renameSync(tmp,DATA_FILE);}
async function initializeStore(){if(REMOTE_STORE){const value=await redisCommand(['GET','sitesure:state']);if(value){db=JSON.parse(value);return;}await save();return;}if(process.env.VERCEL)throw new Error('Connect Upstash Redis to Vercel and redeploy; this app needs durable storage.');try{db=fs.existsSync(DATA_FILE)?JSON.parse(fs.readFileSync(DATA_FILE,'utf8')):seed();}catch(e){console.error('Could not load data store:',e.message);db=seed();}if(!fs.existsSync(DATA_FILE))await save();}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function lockStore(){if(!REMOTE_STORE)return async()=>{};const token=uid();for(let attempt=0;attempt<80;attempt++){const acquired=await redisCommand(['SET','sitesure:lock',token,'NX','PX',30000]);if(acquired==='OK'){let released=false;return async()=>{if(released)return;released=true;await redisCommand(['EVAL',"if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end",1,'sitesure:lock',token]);};}await sleep(100);}throw new Error('Site is busy. Please retry in a moment.');}
const event=(type,text)=>{db.events.unshift({id:uid(),type,text,time:now()});db.events=db.events.slice(0,30);};
const safeText=(v,max=180)=>typeof v==='string'?v.trim().slice(0,max):'';
function json(res,status,data){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','access-control-allow-origin':'*'});res.end(JSON.stringify(data));}
async function body(req){let s='';for await(const c of req)s+=c;if(s.length>1e6)throw new Error('Request too large');return s?JSON.parse(s):{};}
function toolResult(value){return {content:[{type:'text',text:JSON.stringify(value,null,2)}],structuredContent:value,isError:false};}
const tools=[
 {name:'list_checklists',description:'List the venue’s active checklists and their completion status. Use this before editing or starting work.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'create_checklist',description:'Create a reusable, human-editable inspection or operating checklist in SiteSure. Keep each item a single observable action. The app does not generate or validate regulatory advice.',inputSchema:{type:'object',properties:{title:{type:'string',description:'Short checklist title'},category:{type:'string',description:'e.g. Daily opening, Weekly inspection'},frequency:{type:'string',description:'e.g. Every day, Every Monday'},owner:{type:'string',description:'Role responsible'},items:{type:'array',items:{type:'string'},minItems:1,maxItems:30}},required:['title','items'],additionalProperties:false}},
 {name:'update_checklist',description:'Edit the title, schedule, owner, or items of an existing checklist. Provide only fields to change.',inputSchema:{type:'object',properties:{checklist_id:{type:'string'},title:{type:'string'},category:{type:'string'},frequency:{type:'string'},owner:{type:'string'},items:{type:'array',items:{type:'string'},maxItems:30}},required:['checklist_id'],additionalProperties:false}},
 {name:'start_checklist',description:'Open a new dated checklist run for staff to complete in SiteSure.',inputSchema:{type:'object',properties:{checklist_id:{type:'string'},owner:{type:'string'}},required:['checklist_id'],additionalProperties:false}},
 {name:'log_issue',description:'Record a maintenance or safety issue for the venue team to track and resolve.',inputSchema:{type:'object',properties:{title:{type:'string'},area:{type:'string'},priority:{type:'string',enum:['low','medium','high']},note:{type:'string'},reported_by:{type:'string'}},required:['title','area','priority'],additionalProperties:false}}
];
async function callTool(name,a){
 if(name==='list_checklists')return toolResult({site:db.site,checklists:db.checklists.map(c=>({...c,items:c.items.map(i=>({...i}))})),activeRuns:db.runs});
 if(name==='create_checklist'){
  const title=safeText(a.title,100), items=Array.isArray(a.items)?a.items.map(x=>safeText(x,220)).filter(Boolean).slice(0,30):[];
  if(!title||!items.length)throw Error('Provide a title and at least one checklist item.');
  const c={id:uid(),title,category:safeText(a.category,60)||'Operations',frequency:safeText(a.frequency,60)||'As needed',owner:safeText(a.owner,80)||'Site team',createdAt:now(),items:items.map(text=>({id:uid(),text,done:false}))};
  db.checklists.unshift(c);event('check',`Claude added “${c.title}” to your checklists`);await save();return toolResult(c);
 }
 if(name==='update_checklist'){
  const c=db.checklists.find(x=>x.id===a.checklist_id);if(!c)throw Error('Checklist not found. Call list_checklists to see current IDs.');
  for(const k of ['title','category','frequency','owner'])if(a[k]!==undefined)c[k]=safeText(a[k],k==='title'?100:80);
  if(a.items!==undefined){if(!Array.isArray(a.items)||!a.items.length)throw Error('A checklist needs at least one item.');c.items=a.items.map(x=>({id:uid(),text:safeText(x,220),done:false})).filter(x=>x.text);}
  event('check',`Checklist “${c.title}” was updated`);await save();return toolResult(c);
 }
 if(name==='start_checklist'){
  const c=db.checklists.find(x=>x.id===a.checklist_id);if(!c)throw Error('Checklist not found. Call list_checklists to see current IDs.');
  const run={id:uid(),checklistId:c.id,checklistTitle:c.title,date:new Date().toISOString().slice(0,10),completed:0,total:c.items.length,status:'in_progress',owner:safeText(a.owner,80)||c.owner,updatedAt:now()};db.runs.unshift(run);event('check',`${run.owner} started “${c.title}”`);await save();return toolResult(run);
 }
 if(name==='log_issue'){
  const title=safeText(a.title,140),area=safeText(a.area,80);if(!title||!area)throw Error('Provide a title and area.');
  const issue={id:uid(),title,area,priority:a.priority,note:safeText(a.note,1000),reportedBy:safeText(a.reported_by,80)||'Site team',reportedAt:now(),status:'open',checklistId:null};db.issues.unshift(issue);event('issue',`${issue.reportedBy} logged “${title}”`);await save();return toolResult(issue);
 }
 throw Error(`Unknown tool: ${name}`);
}
async function mcp(req,res){
 let msg;try{msg=await body(req)}catch(e){return json(res,400,{jsonrpc:'2.0',id:null,error:{code:-32700,message:'Invalid JSON'}})}
 const {id,method,params={}}=msg;let result;
 try{
  if(method==='initialize')result={protocolVersion:['2025-11-25','2025-06-18','2025-03-26'].includes(params.protocolVersion)?params.protocolVersion:'2025-11-25',capabilities:{tools:{listChanged:false}},serverInfo:{name:'sitesure',version:'1.0.0'},instructions:'SiteSure stores venue checklists and operational issues. Claude drafts content; a human should review it for local policy and regulatory fit before use.'};
  else if(method==='notifications/initialized'||method==='notifications/cancelled'){res.writeHead(202);return res.end();}
  else if(method==='ping')result={};
  else if(method==='tools/list')result={tools,ttlMs:300000,cacheScope:'global'};
  else if(method==='tools/call'){try{result=await callTool(params.name,params.arguments||{})}catch(e){result={content:[{type:'text',text:e.message}],isError:true};}}
  else return json(res,200,{jsonrpc:'2.0',id,error:{code:-32601,message:`Method not found: ${method}`}});
  if(id===undefined){res.writeHead(202);return res.end();}
  return json(res,200,{jsonrpc:'2.0',id,result});
 }catch(e){return json(res,200,{jsonrpc:'2.0',id,error:{code:-32603,message:'Internal error'}})}
}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(req.method==='OPTIONS'){res.writeHead(204,{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS','access-control-allow-headers':'content-type,mcp-session-id,authorization,mcp-protocol-version,mcp-method,mcp-name'});return res.end();}
 if(url.pathname==='/health')return json(res,200,{ok:true,service:'sitesure',time:now()});
 if((url.pathname==='/mcp'&&req.method==='POST')||url.pathname.startsWith('/api/')){let release;try{release=await lockStore();if(REMOTE_STORE){const value=await redisCommand(['GET','sitesure:state']);if(value)db=JSON.parse(value);}let released=false;const unlock=async()=>{if(released)return;released=true;try{await release();}catch(e){console.error('Could not release data lock:',e.message);}};res.once('finish',unlock);res.once('close',unlock);}catch(e){if(release)await release();return json(res,503,{error:e.message});}}
 if(url.pathname==='/mcp'&&req.method!=='POST'){res.writeHead(405,{'allow':'POST, OPTIONS'});return res.end();}
 if(url.pathname==='/mcp'&&req.method==='POST'){
  const modern=req.headers['mcp-protocol-version']==='2026-07-28';
  if(modern){let raw='';try{for await(const chunk of req)raw+=chunk;const msg=JSON.parse(raw);const method=req.headers['mcp-method'],name=req.headers['mcp-name'];if(!method||method!==msg.method||!req.headers['mcp-protocol-version']||(msg.method==='tools/call'&&(!name||name!==msg.params?.name))){return json(res,400,{jsonrpc:'2.0',id:msg.id??null,error:{code:-32020,message:'MCP routing headers do not match the request'}})}req._mcpBody=raw;}catch{return json(res,400,{jsonrpc:'2.0',id:null,error:{code:-32700,message:'Invalid JSON'}})}
  }
  if(req._mcpBody){const old=req;const clone={...old};clone[Symbol.asyncIterator]=async function*(){yield Buffer.from(old._mcpBody)};return mcp(clone,res)}
  return mcp(req,res)
 }
 if(url.pathname==='/api/state'&&req.method==='GET')return json(res,200,db);
 if(url.pathname==='/api/site'&&req.method==='PUT'){
  try{const a=await body(req);db.site.name=safeText(a.name,80)||db.site.name;db.site.location=safeText(a.location,100)||db.site.location;await save();return json(res,200,db.site)}catch(e){return json(res,400,{error:e.message})}
 }
 if(url.pathname.startsWith('/api/')){
  try{
   const a=await body(req);let m=url.pathname.match(/^\/api\/checklists\/([^/]+)\/items\/([^/]+)$/);
   if(req.method==='POST'&&url.pathname==='/api/checklists'){const title=safeText(a.title,100),items=Array.isArray(a.items)?a.items.map(x=>safeText(x,220)).filter(Boolean).slice(0,30):[];if(!title||!items.length)return json(res,400,{error:'Add a title and at least one step.'});const c={id:uid(),title,category:safeText(a.category,60)||'Operations',frequency:safeText(a.frequency,60)||'As needed',owner:safeText(a.owner,80)||'Site team',createdAt:now(),items:items.map(text=>({id:uid(),text,done:false}))};db.checklists.unshift(c);event('check',`“${c.title}” was added to checklists`);await save();return json(res,201,c)}
   m=url.pathname.match(/^\/api\/checklists\/([^/]+)$/);if(req.method==='PATCH'&&m){const c=db.checklists.find(x=>x.id===m[1]);if(!c)return json(res,404,{error:'Checklist not found'});for(const k of ['title','category','frequency','owner'])if(a[k]!==undefined)c[k]=safeText(a[k],k==='title'?100:80);if(a.items!==undefined){if(!Array.isArray(a.items)||!a.items.length)return json(res,400,{error:'A checklist needs at least one step.'});c.items=a.items.map(text=>({id:uid(),text:safeText(text,220),done:false})).filter(x=>x.text)}event('check',`“${c.title}” was updated`);await save();return json(res,200,c)}
   if(req.method==='POST'&&url.pathname==='/api/runs'){const c=db.checklists.find(x=>x.id===a.checklistId);if(!c)return json(res,404,{error:'Checklist not found'});const run={id:uid(),checklistId:c.id,checklistTitle:c.title,date:new Date().toISOString().slice(0,10),completed:0,total:c.items.length,status:'in_progress',owner:safeText(a.owner,80)||c.owner,updatedAt:now()};c.items.forEach(i=>i.done=false);db.runs.unshift(run);event('check',`${run.owner} started “${c.title}”`);await save();return json(res,201,run)}
   if(req.method==='PATCH'&&m){const c=db.checklists.find(x=>x.id===m[1]),i=c?.items.find(x=>x.id===m[2]);if(!i)return json(res,404,{error:'Checklist item not found'});i.done=Boolean(a.done);const run=[...db.runs].reverse().find(x=>x.checklistId===c.id&&x.status==='in_progress');if(run){run.completed=c.items.filter(x=>x.done).length;run.total=c.items.length;run.updatedAt=now();if(run.completed===run.total){run.status='complete';event('check',`“${c.title}” was completed by ${run.owner}`)}}else{const completed=c.items.filter(x=>x.done).length;let newRun={id:uid(),checklistId:c.id,checklistTitle:c.title,date:new Date().toISOString().slice(0,10),completed,total:c.items.length,status:completed===c.items.length?'complete':'in_progress',owner:c.owner,updatedAt:now()};db.runs.unshift(newRun)}await save();return json(res,200,{item:i,checklist:c});}
   m=url.pathname.match(/^\/api\/issues\/([^/]+)$/);if(req.method==='PATCH'&&m){const issue=db.issues.find(x=>x.id===m[1]);if(!issue)return json(res,404,{error:'Issue not found'});if(['open','in_progress','resolved'].includes(a.status))issue.status=a.status;if(a.note!==undefined)issue.note=safeText(a.note,1000);event('issue',`Issue “${issue.title}” marked ${issue.status.replace('_',' ')}`);await save();return json(res,200,issue)}
   if(req.method==='POST'&&url.pathname==='/api/issues'){const title=safeText(a.title,140),area=safeText(a.area,80);if(!title||!area)return json(res,400,{error:'Add an issue and area.'});const issue={id:uid(),title,area,priority:['low','medium','high'].includes(a.priority)?a.priority:'medium',status:'open',reportedBy:safeText(a.reportedBy,80)||'Site team',reportedAt:now(),note:safeText(a.note,1000),checklistId:null};db.issues.unshift(issue);event('issue',`${issue.reportedBy} logged “${title}”`);await save();return json(res,201,issue)}
   if(req.method==='DELETE'&&url.pathname.startsWith('/api/runs/')){const id=url.pathname.split('/').pop();db.runs=db.runs.filter(r=>r.id!==id);await save();return json(res,200,{ok:true})}
   return json(res,404,{error:'Not found'});
  }catch(e){return json(res,400,{error:e.message})}
 }
 let file=path.join(__dirname,'public',url.pathname==='/'?'index.html':decodeURIComponent(url.pathname).replace(/^\/+/,''));if(!file.startsWith(path.join(__dirname,'public')))return json(res,403,{error:'Forbidden'});
 fs.readFile(file,(err,data)=>{if(err)return json(res,404,{error:'Not found'});res.writeHead(200,{'content-type':MIME[path.extname(file)]||'application/octet-stream','cache-control':path.extname(file)==='.html'?'no-cache':'public, max-age=3600'});res.end(data)});
});
initializeStore().then(()=>server.listen(PORT,'0.0.0.0',()=>console.log(`SiteSure listening on http://localhost:${PORT}`))).catch(error=>{console.error('SiteSure could not initialize storage:',error.message);process.exitCode=1;});
