// Fresh Frogs persistent, site-only morph records; legacy KV records are preserved.
const COLLECTION = "0xbe4bef8735107db540de269ff82c7de9ef68c51b";
const STAKING = "0xcb1ee125cff4051a10a55a09b10613876c4ef199";
const SITE = "https://freshfrogs.github.io";
const ZERO = "0x" + "0".repeat(40);
const ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const RPCS = ["https://ethereum-rpc.publicnode.com", "https://eth-mainnet.g.alchemy.com/public"];
const MAX_AGE = 300000, ALGO = "pond-blend-v1", MORPH_COST = 10n**18n, WELCOME_FLYZ = 10n*10n**18n;
const FLYZ_TOKEN = "0xd71d2f57819ae4be6924a36591ec6c164e087e63";
const savingWallets=new Set(),savingFrogs=new Set();
const isId = n => Number.isInteger(n) && n >= 1 && n <= 4040;
const isAddress = s => typeof s === "string" && /^0x[0-9a-f]{40}$/.test(s);
const word = n => typeof n === "string" && n.startsWith("0x") ? n.slice(2).padStart(64,"0") : BigInt(n).toString(16).padStart(64,"0");
const hex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
const prefix = id => "v2:morph:" + String(id).padStart(4,"0") + ":";
const currentKey = id => "v2:token:" + String(id).padStart(4,"0");
function response(body,status=200,legacy=false){
 return new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json;charset=utf-8","Cache-Control":"no-store","Access-Control-Allow-Origin":legacy?"*":SITE,"Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"Content-Type","Vary":"Origin"}});
}
function fail(message,status=400){const error=new Error(message);error.status=status;throw error;}
function morphMessage(v){
 return ["Fresh Frogs: save site morph","Website: "+SITE,"Network: Ethereum mainnet (1)","Wallet: "+v.wallet,"Frog to morph: #"+v.baseId,"Partner frog: #"+v.donorId,"Morph rule: "+ALGO,"Cost: 1 soft-claimed $FLYZ (website credit)","Issued at (ms): "+v.issuedAt,"Request: "+v.nonce,"This changes the appearance on the Fresh Frogs website only. No NFT transfer, approval, or blockchain transaction."].join("\n");
}
async function rpc(calls){
 for(const endpoint of RPCS){
  try{
   const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(calls.map(([method,params],i)=>({jsonrpc:"2.0",id:i+1,method,params}))),signal:AbortSignal.timeout(9000)});
   if(!res.ok)continue;
   const json=await res.json();if(!Array.isArray(json))continue;
   const values=calls.map((_,i)=>json.find(x=>x.id===i+1));
   if(values.every(x=>x&&(typeof x.result==="string"||calls[x.id-1]?.[0]==="eth_getTransactionReceipt"&&x.result&&typeof x.result==="object")&&!x.error))return values.map(x=>x.result);
  }catch{}
 }
 fail("Ethereum verification is temporarily unavailable. Please retry.",503);
}
function addressResult(value){
 if(typeof value!=="string"||!/^0x[0-9a-f]{64}$/i.test(value)||!/^0x0{24}/i.test(value))fail("Invalid Ethereum ownership response.",503);
 return "0x"+value.slice(-40).toLowerCase();
}
function call(to,data,block){return ["eth_call",[{to,data},block]];}
async function verifyIntent(v,signature){
 const bytes=new TextEncoder().encode(morphMessage(v));
 const head=new TextEncoder().encode("\x19Ethereum Signed Message:\n"+bytes.length);
 const [hash,block]=await rpc([["web3_sha3",["0x"+hex(head)+hex(bytes)]],["eth_blockNumber",[]]]);
 if(!/^0x[0-9a-f]{64}$/i.test(hash)||!/^0x[0-9a-f]+$/i.test(block))fail("Invalid Ethereum verification response.",503);
 const r=signature.slice(2,66),s=signature.slice(66,130);
 let recovery=parseInt(signature.slice(130),16);if(recovery===0||recovery===1)recovery+=27;
 if((recovery!==27&&recovery!==28)||BigInt("0x"+r)===0n||BigInt("0x"+r)>=ORDER||BigInt("0x"+s)===0n||BigInt("0x"+s)>ORDER/2n)fail("Invalid wallet signature.",401);
 const [signer,baseOwner,baseStaker,donorOwner,donorStaker,reward,walletBalance]=await rpc([
  call("0x0000000000000000000000000000000000000001",hash+word(recovery)+r+s,block),
  call(COLLECTION,"0x6352211e"+word(v.baseId),block),
  call(STAKING,"0x94067045"+word(v.baseId),block),
  call(COLLECTION,"0x6352211e"+word(v.donorId),block),
  call(STAKING,"0x94067045"+word(v.donorId),block),
  call(STAKING,"0xf854a27f"+word(v.wallet),block),
  call(FLYZ_TOKEN,"0x70a08231"+word(v.wallet),block)
 ]);
 if(signer==="0x"||addressResult(signer)!==v.wallet)fail("Wallet signature does not match.",401);
 const base=addressResult(baseOwner);
 if(base!==STAKING||addressResult(baseStaker)!==v.wallet)fail("Stake the frog you want to morph first.",403);
 const donor=addressResult(donorOwner);
 if(donor!==v.wallet&&(donor!==STAKING||addressResult(donorStaker)!==v.wallet))fail("The partner frog must be owned or staked by your wallet.",403);
 if(!/^0x[0-9a-f]{64}$/i.test(reward)||!/^0x[0-9a-f]{64}$/i.test(walletBalance))fail("Invalid FLYZ balance response.",503);
 return {revision:hash.toLowerCase(),available:BigInt(reward),walletBalance:BigInt(walletBalance)};
}
function validateIntent(body){
 if(!body||typeof body!=="object"||Array.isArray(body))fail("Invalid morph request.");
 const {wallet,baseId,donorId,issuedAt,nonce,signature}=body;
 if(!isAddress(wallet)||wallet===ZERO||!isId(baseId)||!isId(donorId)||baseId===donorId)fail("Choose two different valid frogs and connect your wallet.");
 if(!Number.isSafeInteger(issuedAt)||issuedAt<Date.now()-MAX_AGE||issuedAt>Date.now()+30000)fail("Morph request expired. Please sign again.",400);
 if(typeof nonce!=="string"||!/^[0-9a-f]{32}$/.test(nonce)||typeof signature!=="string"||!/^0x[0-9a-f]{130}$/i.test(signature))fail("A valid wallet signature is required.",401);
 return {wallet,baseId,donorId,issuedAt,nonce,signature:signature.toLowerCase()};
}
function validRecord(record,id){
 return record&&record.version===2&&record.algo===ALGO&&record.baseId===id&&isId(record.donorId)&&record.donorId!==id&&isAddress(record.wallet)&&Number.isSafeInteger(record.issuedAt)&&typeof record.revision==="string"&&/^0x[0-9a-f]{64}$/.test(record.revision);
}
async function latest(env,id){
 const record=await env.MORPHS.get(currentKey(id),"json");
 return validRecord(record,id)?record:null;
}
async function newestRevision(env,id){
 const list=await env.MORPHS.list({prefix:prefix(id),limit:1});
 const key=list.keys[0];
 return key&&validRecord(key.metadata,id)?key.metadata:null;
}
function newer(a,b){
 if(!a)return b;if(!b)return a;
 return a.issuedAt>b.issuedAt||(a.issuedAt===b.issuedAt&&a.revision<b.revision)?a:b;
}
function morphFeeParts(m){
 const cost=m.costWei==="1000000000000000000"?10n**18n:m.costWei==="5000000000000000000"?5n*10n**18n:m.costWei==="10000000000000000000"?10n*10n**18n:0n;
 const welcome=typeof m.welcomeCostWei==="string"&&/^\d{1,78}$/.test(m.welcomeCostWei)?BigInt(m.welcomeCostWei):0n;
 return {cost,welcome:welcome<=cost?welcome:0n};
}
function softAllowance(record,pending,walletHeld){
 const min=(a,b)=>a<b?a:b,whole=n=>n/FLYZ_UNIT*FLYZ_UNIT;
 const available=whole(pending)+2n*whole(walletHeld);
 const marked=record?min(BigInt(record.balanceWei),whole(pending))+2n*min(BigInt(record.walletWei||"0"),whole(walletHeld)):0n;
 return {available,marked};
}
async function saveMorph(request,env){
 if(request.headers.get("Origin")&&request.headers.get("Origin")!==SITE)fail("Invalid website origin.",403);
 const length=Number(request.headers.get("Content-Length")||0);
 if(length>8192)fail("Morph request is too large.",413);
 const raw=await request.text();if(raw.length>8192)fail("Morph request is too large.",413);
 let body;try{body=JSON.parse(raw)}catch{fail("Invalid JSON.")}
 const v=validateIntent(body);
 // Serialize ordinary overlapping requests in this Worker instance.
 if(savingWallets.has(v.wallet)||savingFrogs.has(v.baseId))fail("Another morph is being saved. Please wait.",429);
 savingWallets.add(v.wallet);savingFrogs.add(v.baseId);
 try{
  if(await latest(env,v.baseId)||await newestRevision(env,v.baseId))fail("This frog has already morphed.",409);
  const soft=await readSoftRecord(env,v.wallet);
  // Existing signed ownership verification also establishes eligibility for the one-time holder credit.
  const {revision,available,walletBalance}=await verifyIntent(v,v.signature);
  const {marked}=softAllowance(soft,available,walletBalance);
  const creditCycle=soft?.cycle||soft?.revision||null;
  // Count successful paid morph records, never preview requests or failed saves.
  // One collection metadata scan on an actual signed morph; no additional debit write.
  const paid=new Map();let cursor;
  do{
   const page=await env.MORPHS.list({prefix:"v2:morph:",limit:1000,cursor});
   for(const {metadata:m} of page.keys)if(validRecord(m,m?.baseId)&&m.wallet===v.wallet&&morphFeeParts(m).cost>0n)paid.set(m.baseId,newer(paid.get(m.baseId),m));
   cursor=page.list_complete?undefined:page.cursor;
  }while(cursor);
  // Welcome credit is lifetime-per-wallet, never tied to a reward claim cycle.
  let welcomeSpent=0n,earnedSpent=0n;
  for(const m of paid.values()){
   const {cost,welcome}=morphFeeParts(m);
   welcomeSpent+=welcome;
   earnedSpent+=cost-welcome;
  }
  const welcomeRemaining=welcomeSpent<WELCOME_FLYZ?WELCOME_FLYZ-welcomeSpent:0n;
  const earnedRemaining=marked>earnedSpent?marked-earnedSpent:0n;
  const remaining=welcomeRemaining+earnedRemaining;
  if(remaining<MORPH_COST){
   if(soft&&softAllowance(soft,available,walletBalance).available>marked)fail("Refresh your Soft Claim first.",422);
   fail("You need 1 soft $FLYZ to morph.",402);
  }
  const welcomeCost=welcomeRemaining>=MORPH_COST?MORPH_COST:welcomeRemaining;
  if(await latest(env,v.baseId)||await newestRevision(env,v.baseId))fail("This frog has already morphed.",409);
  const currentSoft=await readSoftRecord(env,v.wallet);
  if(currentSoft?.revision!==soft?.revision)fail("Soft balance changed. Refresh and try again.",422);
  const key=prefix(v.baseId)+String(9999999999999-v.issuedAt).padStart(13,"0")+":"+revision.slice(2);
  const record={version:2,algo:ALGO,baseId:v.baseId,donorId:v.donorId,wallet:v.wallet,issuedAt:v.issuedAt,revision,costWei:MORPH_COST.toString(),welcomeCostWei:welcomeCost.toString(),creditCycle};
  // The canonical successful morph IS the charge. Secondary caches are best effort.
  await env.MORPHS.put(key,JSON.stringify({...record,signature:v.signature,nonce:v.nonce}),{metadata:record});
  try{await env.MORPHS.put(currentKey(v.baseId),JSON.stringify(record))}catch{}
  try{await env.MORPHS.delete(MORPH_INDEX_KEY)}catch{}
  return response({ok:true,morph:record,balanceWei:(remaining-MORPH_COST).toString(),welcomeBalanceWei:(welcomeRemaining-welcomeCost).toString(),earnedBalanceWei:(earnedRemaining-(MORPH_COST-welcomeCost)).toString(),spentWei:(earnedSpent+MORPH_COST-welcomeCost).toString()});
 }finally{savingWallets.delete(v.wallet);savingFrogs.delete(v.baseId);}
}

// One shared snapshot replaces separate public KV reads for every card.
// Revision metadata already holds all public fields, so no per-token lookups.
const MORPH_INDEX_KEY="v2:public-index:v1",MORPH_INDEX_TTL=15*60*1000;
async function publicMorphIndex(env){
 let cached=null;
 try{cached=await env.MORPHS.get(MORPH_INDEX_KEY,"json")}catch{}
 if(cached&&Array.isArray(cached.morphs)&&Date.now()-cached.at<MORPH_INDEX_TTL)return response({morphs:cached.morphs});
 const found=new Map();let cursor;
 do{
  const page=await env.MORPHS.list({prefix:"v2:morph:",limit:1000,cursor});
  for(const key of page.keys){const m=key.metadata;if(validRecord(m,m?.baseId))found.set(m.baseId,newer(found.get(m.baseId),m));}
  cursor=page.list_complete?undefined:page.cursor;
 }while(cursor);
 const morphs=[...found.values()];
 try{await env.MORPHS.put(MORPH_INDEX_KEY,JSON.stringify({at:Date.now(),morphs}))}catch{}
 return response({morphs});
}

// Public OpenSea display names only; the API key stays in the encrypted Worker secret.
async function publicProfile(env,address){
 const key="profile:v1:"+address;
 const cached=await env.MORPHS.get(key,"json").catch(()=>null);
 if(cached&&Object.hasOwn(cached,"username"))return cached.username;
 if(!env.OPENSEA_API_KEY)throw Object.assign(Error("Profile lookup is not configured"),{profileStatus:"not_configured"});
 const r=await fetch("https://api.opensea.io/api/v2/accounts/"+address,{
  headers:{"Accept":"application/json","X-API-KEY":env.OPENSEA_API_KEY},
  redirect:"manual",signal:AbortSignal.timeout(12000)
 }).catch(e=>{console.warn("OpenSea profile fetch failed",e.name,e.message);throw Object.assign(Error("Profile request failed"),{profileStatus:e.name==="TimeoutError"?"timeout":"fetch_failed"});});
 let username=null;
 if(r.ok){
  const j=await r.json().catch(e=>{console.warn("OpenSea profile response was not JSON",e.name);throw Object.assign(Error("Invalid profile response"),{profileStatus:"invalid_json"});});
  const n=j.username||j.display_name||j.account?.username;
  if(typeof n==="string"&&n.trim()&&n.length<=100&&!/[\u0000-\u001f\u007f]/.test(n))username=n.trim();
 }else if(r.status!==404)throw Object.assign(Error("OpenSea profile service unavailable"),{profileStatus:"http_"+r.status});
 await env.MORPHS.put(key,JSON.stringify({username}),{expirationTtl:username?86400:21600}).catch(()=>{});
 return username;
}
async function listProfiles(url,env){
 const raw=(url.searchParams.get("addresses")||"").toLowerCase(),list=[...new Set(raw.split(","))];
 if(list.length>8||list.some(a=>!isAddress(a)))fail("Supply up to eight Ethereum addresses.");
 const results=await Promise.allSettled(list.map(address=>publicProfile(env,address)));
 const profiles={},statuses=new Set();let unavailable=false;
 for(let i=0;i<list.length;i++){
  if(results[i].status==="fulfilled")profiles[list[i]]=results[i].value;
  else{unavailable=true;statuses.add(results[i].reason?.profileStatus||"network_or_service_error");}
 }
 return response({profiles,unavailable,...(unavailable?{upstreamStatus:[...statuses]}:{})});
}


// Collection sales are public, but only this fixed endpoint can use the secret.
// Save a single compact snapshot for every visitor; never fan out by token.
const MARKET_KEY="market:sales:v1", MARKET_REFRESH=3600000, MARKET_RETRY=900000, MARKET_PAGE_BUDGET=4;
let marketFlight=null;
function saleRecord(event){
 const asset=event?.nft||event?.asset,p=event?.payment,id=Number(asset?.identifier??asset?.token_id);
 const ts=Number(event?.event_timestamp),currency=String(p?.symbol||p?.currency||"").toUpperCase(),wei=String(p?.quantity??"");
 if(event?.event_type!=="sale"||!isId(id)||String(asset?.contract||"").toLowerCase()!==COLLECTION||!["ETH","WETH"].includes(currency)||Number(p?.decimals)!==18||!/^\d{1,78}$/.test(wei)||BigInt(wei)<=0n||!Number.isSafeInteger(ts)||ts<=0||ts>Date.now()/1000+300)return null;
 return {id,wei,currency,ts};
}
async function marketPage(env,params){
 if(!env.OPENSEA_API_KEY)throw Error("OpenSea is not configured");
 const q=new URLSearchParams({event_type:"sale",limit:"100",...params});
 const r=await fetch("https://api.opensea.io/api/v2/events/collection/fresh-frogs?"+q,{
  headers:{"Accept":"application/json","X-API-KEY":env.OPENSEA_API_KEY},redirect:"manual",signal:AbortSignal.timeout(10000)
 });
 if(!r.ok){const retry=Number(r.headers.get("Retry-After"));throw Object.assign(Error("OpenSea sale feed unavailable"),{retry:Number.isFinite(retry)&&retry>0?Math.min(3600000,retry*1000):0});}
 const j=await r.json(),events=j.asset_events||j.events;
 if(!Array.isArray(events))throw Error("Invalid sale feed");
 return {sales:events.map(saleRecord).filter(Boolean),next:typeof j.next==="string"&&j.next.length<4096&&j.next?j.next:null};
}
async function refreshMarket(env,previous){
 const now=Date.now(),old=previous||{},sales={...(old.sales||{})};
 let budget=MARKET_PAGE_BUDGET,checkedAt=old.checkedAt||0,backfill=old.backfill||null,complete=!!old.complete;
 const merge=page=>{for(const record of page.sales){const prior=sales[record.id];if(!prior||record.ts>prior.ts)sales[record.id]=record;}};
 const scan=async(params,cursor,limit)=>{
  let next=cursor,finished=false;
  const seen=new Set();
  for(let n=0;n<limit&&budget>0;n++){
   if(next&&seen.has(next))throw Error("Repeated sale cursor");if(next)seen.add(next);
   budget--;const page=await marketPage(env,{...params,...(next?{next}:{})});merge(page);next=page.next;
   if(!next){finished=true;break;}
  }
  return {next,finished};
 };
 let error=false,retry=0;
 try{
  if(!checkedAt){
   const initial=await scan({},null,budget);backfill=initial.next;complete=initial.finished;checkedAt=now;
  }else{
   const recent=await scan({after:String(Math.max(0,Math.floor(checkedAt/1000)-86400))},null,complete?budget:Math.min(2,budget));
   if(recent.finished)checkedAt=now;
   if(!complete&&backfill&&budget>0){const older=await scan({},backfill,budget);backfill=older.next;complete=older.finished;}
  }
 }catch(e){error=true;retry=Math.max(MARKET_RETRY,e.retry||0);}
 const snapshot={sales,checkedAt,backfill,complete,retryAt:now+(error?retry:MARKET_REFRESH),unavailable:error&&!checkedAt};
 // The one KV write occurs only after a refresh, never on cache hits.
 await env.MORPHS.put(MARKET_KEY,JSON.stringify(snapshot));
 return snapshot;
}
function marketResponse(snapshot,cacheSeconds=300){
 const body={sales:Object.values(snapshot?.sales||{}),asOf:snapshot?.checkedAt||null,complete:!!snapshot?.complete,unavailable:!snapshot?.checkedAt};
 const res=response(body,body.unavailable?503:200);
 res.headers.set("Cache-Control","public, max-age="+cacheSeconds);
 return res;
}
async function publicMarket(request,env,ctx){
 // Use one canonical edge-cache key; query strings cannot force API refreshes.
 const edgeKey=new Request(new URL("/v2/sales",request.url).href);
 const cache=typeof caches!=="undefined"?caches.default:null;
 if(cache){try{const hit=await cache.match(edgeKey);if(hit)return hit;}catch{}}
 let snapshot;
 try{snapshot=await env.MORPHS.get(MARKET_KEY,"json");}
 catch{return marketResponse(null,60);} // Don't spend API quota if shared storage is unavailable.
 if(!snapshot||Date.now()>=Number(snapshot.retryAt||0)){
  const refresh=()=>{
   if(!marketFlight)marketFlight=refreshMarket(env,snapshot).finally(()=>{marketFlight=null;});
   return marketFlight;
  };
  if(snapshot?.checkedAt&&ctx?.waitUntil){
   // Keep showing the last verified data while refreshing in the background.
   ctx.waitUntil(refresh().catch(()=>{}));
  }else{try{snapshot=await refresh();}catch{return marketResponse(snapshot,60);}}
 }
 const result=marketResponse(snapshot,snapshot?.checkedAt?300:60);
 if(cache&&ctx?.waitUntil)ctx.waitUntil(cache.put(edgeKey,result.clone()).catch(()=>{}));
 return result;
}

 // Frog activity is requested only on a card flip. A bounded, shared cache protects the OpenSea key.
const ACTIVITY_TTL=86400000,ACTIVITY_RETRY=900000,ACTIVITY_DAILY_LIMIT=60;
const activityFlights=new Map();
function activityAddress(v){const a=String(typeof v==="string"?v:v?.address||v?.hash||"").toLowerCase();return isAddress(a)?a:null;}
function activityTransaction(v){const a=String(typeof v==="string"?v:v?.hash||v?.transaction_hash||"").toLowerCase();return /^0x[0-9a-f]{64}$/.test(a)?a:null;}
function activityPayment(p){
 const amount=String(p?.quantity??""),decimals=Number(p?.decimals),symbol=String(p?.symbol||p?.currency||"").toUpperCase();
 return /^\d{1,78}$/.test(amount)&&Number.isInteger(decimals)&&decimals>=0&&decimals<=36&&/^[A-Z0-9]{1,10}$/.test(symbol)?{amount,decimals,symbol}:null;
}
function activityEvent(e,id){
 const type=e?.event_type,ts=Number(e?.event_timestamp),asset=e?.nft||e?.asset;
 if(!["sale","transfer","mint"].includes(type)||!Number.isSafeInteger(ts)||ts<=0||ts>Date.now()/1000+300)return null;
 if(asset&&(asset.identifier!=null||asset.token_id!=null)&&Number(asset.identifier??asset.token_id)!==id)return null;
 if(asset?.contract&&String(asset.contract).toLowerCase()!==COLLECTION)return null;
 const from=activityAddress(e.from_address??e.from_account??e.from??e.seller??e.maker);
 const to=activityAddress(e.to_address??e.to_account??e.to??e.buyer??e.taker);
 const tx=activityTransaction(e.transaction??e.transaction_hash);
 const kind=type==="sale"?"sale":type==="mint"||from===ZERO?"mint":to===STAKING?"stake":from===STAKING?"unstake":"transfer";
 const payment=type==="sale"?activityPayment(e.payment):null;
 return {kind,ts,from,to,tx,payment};
}
function compactActivity(records){
 const priority={transfer:0,mint:2,stake:3,unstake:3,sale:4};
 const byKey=new Map();
 for(const event of records.filter(Boolean)){
  const key=event.tx||[event.ts,event.from,event.to,event.kind].join(":");
  const previous=byKey.get(key);
  if(!previous||priority[event.kind]>priority[previous.kind])byKey.set(key,event);
 }
 return [...byKey.values()].sort((a,b)=>b.ts-a.ts).slice(0,100);
}
function activityResult(record,unavailable=false,retryAt=0){
 const events=Array.isArray(record?.events)?record.events:[];
 return response({events,asOf:record?.asOf||0,partial:!!record?.partial,unavailable,retryAt:retryAt||0});
}
async function refreshActivity(env,id,key,previous){
 const now=Date.now(),day=new Date(now).toISOString().slice(0,10),budgetKey="activity:budget:"+day;
 const endOfDay=Date.parse(day+"T00:00:00Z")+86400000;
 const stale=Array.isArray(previous?.events)?previous:null;
 if(!env.OPENSEA_API_KEY)return activityResult(stale,true,now+ACTIVITY_RETRY);
 // Reserve one of the daily history lookups before contacting OpenSea. If KV is
 // unavailable (or overlapping requests hit its write limit), do not spend API quota.
 try{
  const pause=await env.MORPHS.get("activity:pause","json");
  if(Number(pause?.until)>now)return activityResult(stale,true,pause.until);
  const used=Number((await env.MORPHS.get(budgetKey,"json"))?.used||0);
  if(!Number.isFinite(used)||used>=ACTIVITY_DAILY_LIMIT)return activityResult(stale,true,endOfDay);
  await env.MORPHS.put(budgetKey,JSON.stringify({used:used+1}),{expirationTtl:172800});
 }catch{return activityResult(stale,true,now+ACTIVITY_RETRY);}
 try{
  const q=new URLSearchParams({limit:"100"});
  for(const type of ["sale","transfer","mint"])q.append("event_type",type);
  const r=await fetch("https://api.opensea.io/api/v2/events/chain/ethereum/contract/"+COLLECTION+"/nfts/"+id+"?"+q,{
   headers:{"Accept":"application/json","X-API-KEY":env.OPENSEA_API_KEY},redirect:"manual",signal:AbortSignal.timeout(12000)
  });
  if(!r.ok){
   const delay=Number(r.headers.get("Retry-After"));const retryAt=now+Math.max(ACTIVITY_RETRY,Number.isFinite(delay)&&delay>0?Math.min(delay*1000,86400000):0);
   if(r.status===429||r.status===401||r.status===403)try{await env.MORPHS.put("activity:pause",JSON.stringify({until:retryAt}),{expirationTtl:Math.max(60,Math.ceil((retryAt-now)/1000))});}catch{}
   throw Object.assign(Error("Activity feed unavailable"),{retryAt});
  }
  const j=await r.json(),events=j.asset_events||j.events;if(!Array.isArray(events))throw Error("Invalid activity feed");
  const record={asOf:Date.now(),partial:!!j.next,events:compactActivity(events.map(e=>activityEvent(e,id)))};
  await env.MORPHS.put(key,JSON.stringify(record),{expirationTtl:604800}).catch(()=>{});
  return activityResult(record);
 }catch(e){
  const retryAt=Number(e.retryAt)||now+ACTIVITY_RETRY;
  // Keep the previous successful history while backing off from upstream errors.
  try{await env.MORPHS.put(key,JSON.stringify({...stale,retryAt}),{expirationTtl:604800})}catch{}
  return activityResult(stale,true,retryAt);
 }
}
async function publicActivity(url,env){
 const raw=url.searchParams.get("token")||"",id=Number(raw);
 if(!/^\d{1,4}$/.test(raw)||!isId(id))fail("Supply a valid frog ID.");
 const key="activity:v1:"+id,now=Date.now();let cached;
 try{cached=await env.MORPHS.get(key,"json")}catch{return activityResult(null,true,now+ACTIVITY_RETRY);}
 if(cached?.asOf&&now-cached.asOf<ACTIVITY_TTL&&Array.isArray(cached.events))return activityResult(cached);
 if(Number(cached?.retryAt)>now)return activityResult(cached,true,cached.retryAt);
 if(!activityFlights.has(id)){const job=refreshActivity(env,id,key,cached).finally(()=>activityFlights.delete(id));activityFlights.set(id,job);}
 // Each caller receives its own Response object.
 const result=await activityFlights.get(id);return result.clone();
}

 // Soft claims are an off-chain marker of already-earned rewards, never an ERC20 transfer.
const FLYZ_UNIT=1000000000000000000n,SOFT_PREFIX="soft-claim:v1:";
const softKey=wallet=>SOFT_PREFIX+wallet;
function softClaimMessage(v){
 return ["Fresh Frogs: Soft Claim $FLYZ","Website: "+SITE,"Network: Ethereum mainnet (1)","Wallet: "+v.wallet,
 "Unclaimed rewards: "+(BigInt(v.amountWei)/FLYZ_UNIT).toString()+" $FLYZ","Wallet FLYZ: "+(BigInt(v.walletWei)/FLYZ_UNIT).toString()+" $FLYZ","Soft credit allowance: "+((BigInt(v.amountWei)+2n*BigInt(v.walletWei))/FLYZ_UNIT).toString()+" $FLYZ","Issued at (ms): "+v.issuedAt,"Request: "+v.nonce,
 "This records a website credit allowance: unclaimed rewards plus twice the current wallet balance, minus past morph costs. No transaction, token transfer, approval, or gas fee."].join("\n");
}
function softAmount(value){
 if(typeof value!=="string"||!/^\d{1,78}$/.test(value))fail("Invalid $FLYZ amount.");
 const n=BigInt(value);if(n>=2n**256n||n%FLYZ_UNIT!==0n)fail("Soft claims must be whole $FLYZ.");
 return n;
}
function validSoftRecord(record,wallet){
 return record&&record.version===1&&record.wallet===wallet&&typeof record.balanceWei==="string"&&/^\d{1,78}$/.test(record.balanceWei)&&(record.walletWei===undefined||typeof record.walletWei==="string"&&/^\d{1,78}$/.test(record.walletWei))&&Number.isSafeInteger(record.epoch)&&record.epoch>=0&&/^0x[0-9a-f]+$/i.test(record.block)&&Number.isSafeInteger(record.issuedAt)&&/^0x[0-9a-f]{64}$/.test(record.revision);
}
async function readSoftRecord(env,wallet){
 const row=await env.MORPHS.get(softKey(wallet),"json");
 return validSoftRecord(row,wallet)?row:null;
}
async function publicSoftClaim(url,env){
 const wallet=String(url.searchParams.get("wallet")||"").toLowerCase();
 if(!isAddress(wallet)||wallet===ZERO)fail("Supply a valid wallet address.");
 return response({record:await readSoftRecord(env,wallet)});
}
function decodeSoftEpoch(raw){
 if(typeof raw!=="string"||!/^0x[0-9a-f]{192}$/i.test(raw))fail("Invalid staking checkpoint.",503);
 const epoch=Number(BigInt("0x"+raw.slice(66,130)));if(!Number.isSafeInteger(epoch)||epoch<0)fail("Invalid staking checkpoint.",503);
 return epoch;
}
// A claim transfer is only looked up on a changed checkpoint when a reset is ambiguous.
async function confirmedRewardClaim(tx,wallet,prior,block){
 if(typeof tx!=="string"||!/^0x[0-9a-f]{64}$/i.test(tx))return false;
 const [receipt]=await rpc([["eth_getTransactionReceipt",[tx]]]);
 return receipt.status==="0x1"&&BigInt(receipt.blockNumber)>BigInt(prior.block)&&BigInt(receipt.blockNumber)<=BigInt(block)&&Array.isArray(receipt.logs)&&receipt.logs.some(log=>
  log.address?.toLowerCase()===FLYZ_TOKEN&&log.topics?.[0]?.toLowerCase()==="0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"&&log.topics?.[1]?.toLowerCase()==="0x"+word(STAKING)&&log.topics?.[2]?.toLowerCase()==="0x"+word(wallet)&&BigInt(log.data)>0n);
}
async function saveSoftClaim(request,env){
 if(request.headers.get("Origin")&&request.headers.get("Origin")!==SITE)fail("Invalid website origin.",403);
 if(Number(request.headers.get("Content-Length")||0)>4096)fail("Soft claim request too large.",413);
 const raw=await request.text();if(raw.length>4096)fail("Soft claim request too large.",413);
 let v;try{v=JSON.parse(raw)}catch{fail("Invalid JSON.")}
 if(!v||typeof v!=="object"||!isAddress(v.wallet)||v.wallet===ZERO)fail("Connect your wallet.");
 const requested=softAmount(v.amountWei),requestedWallet=softAmount(v.walletWei);
 if(requested===0n&&requestedWallet===0n)fail("No whole $FLYZ available to soft claim.");
 if(!Number.isSafeInteger(v.issuedAt)||v.issuedAt<Date.now()-MAX_AGE||v.issuedAt>Date.now()+30000)fail("Soft claim expired. Please sign again.");
 if(typeof v.nonce!=="string"||!/^[0-9a-f]{32}$/.test(v.nonce)||typeof v.signature!=="string"||!/^0x[0-9a-f]{130}$/i.test(v.signature))fail("A valid wallet signature is required.",401);
 const signature=v.signature.toLowerCase(),r=signature.slice(2,66),s=signature.slice(66,130);
 let recovery=parseInt(signature.slice(130),16);if(recovery===0||recovery===1)recovery+=27;
 if((recovery!==27&&recovery!==28)||BigInt("0x"+r)===0n||BigInt("0x"+r)>=ORDER||BigInt("0x"+s)===0n||BigInt("0x"+s)>ORDER/2n)fail("Invalid wallet signature.",401);
 const bytes=new TextEncoder().encode(softClaimMessage(v)),head=new TextEncoder().encode("\x19Ethereum Signed Message:\n"+bytes.length);
 const [hash,block]=await rpc([["web3_sha3",["0x"+hex(head)+hex(bytes)]],["eth_blockNumber",[]]]);
 if(!/^0x[0-9a-f]{64}$/i.test(hash)||!/^0x[0-9a-f]+$/i.test(block))fail("Ethereum verification unavailable.",503);
 // Both the reward amount and checkpoint are verified at the very same Ethereum block.
 const [signer,rawReward,stakerState,rawWallet]=await rpc([
  call("0x0000000000000000000000000000000000000001",hash+word(recovery)+r+s,block),
  call(STAKING,"0xf854a27f"+word(v.wallet),block),
  call(STAKING,"0x9168ae72"+word(v.wallet),block),
  call(FLYZ_TOKEN,"0x70a08231"+word(v.wallet),block)
 ]);
 if(signer==="0x"||addressResult(signer)!==v.wallet)fail("Wallet signature does not match.",401);
 if(!/^0x[0-9a-f]{64}$/i.test(rawReward)||!/^0x[0-9a-f]{64}$/i.test(rawWallet))fail("Invalid FLYZ balance response.",503);
 const available=BigInt(rawReward),walletBalance=BigInt(rawWallet),epoch=decodeSoftEpoch(stakerState),availableWei=available.toString(),walletWei=walletBalance.toString();
 if(requested>available||requestedWallet>walletBalance)fail("FLYZ balance changed. Review and sign again.",409);
 const prior=await readSoftRecord(env,v.wallet),revision=hash.toLowerCase();
 if(prior?.revision===revision)return response({ok:true,record:prior,availableWei,walletWei});
 if(prior&&prior.issuedAt>=v.issuedAt)fail("A newer soft claim is already saved. Refresh and try again.",409);
 // Absolute snapshots, not credited deltas: repeating a claim cannot replenish spent credits.
 if(prior&&BigInt(prior.balanceWei)>=requested&&BigInt(prior.walletWei||"0")>=requestedWallet)return response({ok:true,record:prior,availableWei,walletWei});
 const record={version:1,wallet:v.wallet,balanceWei:requested.toString(),walletWei:requestedWallet.toString(),epoch,block:block.toLowerCase(),issuedAt:v.issuedAt,revision,cycle:prior?.cycle||prior?.revision||revision};
 await env.MORPHS.put(softKey(v.wallet),JSON.stringify(record));
 return response({ok:true,record,availableWei,walletWei});
}


 // One small shared ranking, refreshed no more than once every 24 hours.
const TOP_KEY="holders:top:v2",TOP_TTL=86400000,TOP_RETRY=21600000;
const GIVEAWAY="0xceed98bf7f53f87e6ba701b8fd9d426a2d28b359";
const SCOUT_API="https://eth.blockscout.com/api/v2";
let topFlight=null;
const excludedHolder=a=>a===ZERO||a===STAKING||a===GIVEAWAY;
async function scoutPage(path,params={}){
 const url=new URL(SCOUT_API+path);
 for(const [key,value] of Object.entries(params))if(value!==null&&["string","number"].includes(typeof value))url.searchParams.set(key,String(value));
 const r=await fetch(url.href,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error("Public NFT index HTTP "+r.status);
 const data=await r.json();if(!Array.isArray(data.items))throw Error("Invalid NFT index");
 return data;
}
async function topMulticall(calls,block){
 if(!calls.length)return [];
 const tuples=calls.map(([to,data])=>word(to)+word(1)+word(96)+word(data.length/2)+data.padEnd(Math.ceil(data.length/64)*64,"0"));
 let offset=tuples.length*32;const offsets=tuples.map(t=>{const v=word(offset);offset+=t.length/2;return v;});
 const [raw]=await rpc([call("0xca11bde05977b3631167028862be2a173976ca11","0x82ad56cb"+word(32)+word(tuples.length)+offsets.join("")+tuples.join(""),block)]);
 if(!/^0x[0-9a-f]+$/i.test(raw))throw Error("Invalid multicall");
 const bytes=raw.slice(2),read=at=>{if(!Number.isSafeInteger(at)||at<0||at*2+64>bytes.length)throw Error("Incomplete multicall");return BigInt("0x"+bytes.slice(at*2,at*2+64));};
 const start=Number(read(0)),n=Number(read(start)),head=start+32;if(n!==calls.length)throw Error("Incomplete multicall");
 return calls.map((_,i)=>{const off=head+Number(read(head+i*32)),p=off+Number(read(off+32));if(read(off)!==1n||read(p)!==32n||p*2+128>bytes.length)throw Error("Incomplete contract read");return "0x"+bytes.slice(p*2+64,p*2+128);});
}
async function rankedHolders(){
 // The holder endpoint is sorted by balance. Only the first page plus ALL stakers
 // is normally necessary; more holder pages are read if the third rank is near the cutoff.
 const holders=new Map(),stakes=new Map(),ids=new Set(),seen=new Set();
 let params={holder_address_hash:STAKING},done=false;
 for(let p=0;p<85;p++){
  const page=await scoutPage("/tokens/"+COLLECTION+"/instances",params);
  for(const item of page.items){const id=Number(item.id);if(!isId(id))throw Error("Invalid staked token");ids.add(id);}
  if(!page.next_page_params){done=true;break;}
  const key=JSON.stringify(page.next_page_params);if(seen.has(key))throw Error("Repeated staking page");seen.add(key);params={...page.next_page_params,holder_address_hash:STAKING};
 }
 if(!done)throw Error("Incomplete staking index");
 const [block]=await rpc([["eth_blockNumber",[]]]);if(!/^0x[0-9a-f]+$/i.test(block))throw Error("Invalid block");
 const tokens=[...ids];
 for(let at=0;at<tokens.length||at===0;at+=60){
  const part=tokens.slice(at,at+60),calls=[];
  if(at===0)calls.push([COLLECTION,"70a08231"+word(STAKING)]);
  for(const id of part)calls.push([COLLECTION,"6352211e"+word(id)],[STAKING,"94067045"+word(id)]);
  const values=await topMulticall(calls,block);
  if(at===0&&BigInt(values.shift())!==BigInt(ids.size))throw Error("Stake index changed; retry later");
  for(let i=0;i<part.length;i++){if(addressResult(values[2*i])!==STAKING)throw Error("Stake ownership changed");const owner=addressResult(values[2*i+1]);if(!excludedHolder(owner))stakes.set(owner,(stakes.get(owner)||0)+1);}
 }
 // Include staked-only wallets; verify the direct wallet balances at the same block.
 const direct=new Map();
 async function verifyHeld(addresses){
  const missing=[...new Set(addresses)].filter(a=>!excludedHolder(a)&&!direct.has(a));
  for(let at=0;at<missing.length;at+=60){const part=missing.slice(at,at+60),values=await topMulticall(part.map(a=>[COLLECTION,"70a08231"+word(a)]),block);for(let i=0;i<part.length;i++){const n=Number(BigInt(values[i]));if(!Number.isSafeInteger(n)||n<0||n>4040)throw Error("Invalid holder balance");direct.set(part[i],n);}}
 }
 await verifyHeld([...stakes.keys()]);
 const ranked=()=>[...direct].map(([address,held])=>({address,held,staked:stakes.get(address)||0,total:held+(stakes.get(address)||0)})).filter(r=>r.total>0).sort((a,b)=>b.total-a.total||b.staked-a.staked||a.address.localeCompare(b.address));
 params={};seen.clear();let previous=Infinity;
 for(let p=0;p<20;p++){
  const page=await scoutPage("/tokens/"+COLLECTION+"/holders",params),addresses=[];
  for(const item of page.items){
   const address=String(item.address?.hash||"").toLowerCase(),value=Number(item.value);
   if(!isAddress(address)||!Number.isSafeInteger(value)||value<0||value>4040||value>previous)throw Error("Invalid holder order");
   previous=value;if(!excludedHolder(address)){holders.set(address,value);addresses.push(address);}
  }
  await verifyHeld(addresses);
  const top=ranked();
  if(!page.next_page_params||(top.length>=3&&top[2].total>previous))return top.slice(0,3);
  const key=JSON.stringify(page.next_page_params);if(seen.has(key))throw Error("Repeated holder page");seen.add(key);params=page.next_page_params;
 }
 throw Error("Incomplete holder ranking");
}
async function refreshTopHolders(env,old){
 let snapshot;
 try{
  const rows=await rankedHolders();
  if(!rows.length)throw Error("Empty holder rankings");
  const names=await Promise.all(rows.map(r=>publicProfile(env,r.address).catch(()=>null)));
  snapshot={rows:rows.map((r,i)=>({...r,name:names[i]})),checkedAt:Date.now(),retryAt:Date.now()+TOP_TTL};
 }catch(error){const message=String(error?.message||"Ranking unavailable").slice(0,120);console.warn("Top holders:",message);snapshot={rows:old?.rows||[],checkedAt:old?.checkedAt||null,retryAt:Date.now()+TOP_RETRY,error:message};}
 try{await env.MORPHS.put(TOP_KEY,JSON.stringify(snapshot))}catch{}
 return snapshot;
}
async function publicTopHolders(request,env,ctx){
 const edgeKey=new Request(new URL("/v2/top-holders",request.url).href),cache=typeof caches!=="undefined"?caches.default:null;
 if(cache){try{const hit=await cache.match(edgeKey);if(hit)return hit;}catch{}}
 let snapshot;try{snapshot=await env.MORPHS.get(TOP_KEY,"json");}catch{snapshot=null;const res=response({rows:[],asOf:null},503);res.headers.set("Cache-Control","public, max-age=900");return res;}
 if(!snapshot||Date.now()>=Number(snapshot.retryAt||0)){
  const refresh=()=>{if(!topFlight)topFlight=refreshTopHolders(env,snapshot).finally(()=>{topFlight=null;});return topFlight;};
  if(snapshot?.checkedAt&&ctx?.waitUntil)ctx.waitUntil(refresh());else snapshot=await refresh();
 }
 const result=response({rows:snapshot?.rows||[],asOf:snapshot?.checkedAt||null,...(!snapshot?.checkedAt&&snapshot?.error?{error:snapshot.error}:{})},snapshot?.checkedAt?200:503);
 result.headers.set("Cache-Control","public, max-age="+(snapshot?.checkedAt?Math.max(60,Math.min(21600,Math.ceil((Number(snapshot.retryAt||0)-Date.now())/1000))):900));
 if(cache&&ctx?.waitUntil)ctx.waitUntil(cache.put(edgeKey,result.clone()).catch(()=>{}));
 return result;
}

// One-time OpenSea rank snapshot. Fixed parts and permanent KV cache avoid per-card API requests.
const rankImports=new Map();
async function publicRankSnapshot(url,env){
 const raw=url.searchParams.get("part");
 if(!/^\d$/.test(raw||"")||Number(raw)>9)fail("Choose part 0–9.",400);
 const part=Number(raw),key="v2:opensea:rank-snapshot:20261223b:"+part;
 const cached=await env.MORPHS.get(key,"json");
 if(cached)return response(cached,cached.error?503:200);
 if(!env.OPENSEA_API_KEY)fail("OpenSea not configured.",503);
 if(rankImports.has(part))return await rankImports.get(part);
 const job=(async()=>{
  const ranks=[],missing=[],first=part*400+1,end=Math.min((part+1)*400,3896);
  try{
   for(let offset=first;offset<=end;offset+=20){
    const identifiers=Array.from({length:Math.min(20,end-offset+1)},(_,i)=>({chain:"ethereum",contract_address:COLLECTION,token_id:String(offset+i)}));
    const r=await fetch("https://api.opensea.io/api/v2/nfts/batch",{method:"POST",headers:{"Accept":"application/json","Content-Type":"application/json","X-API-KEY":env.OPENSEA_API_KEY},body:JSON.stringify({identifiers}),redirect:"manual",signal:AbortSignal.timeout(15000)});
    if(!r.ok){const detail=(await r.text()).replaceAll(env.OPENSEA_API_KEY,"[redacted]").slice(0,240);throw Error("OpenSea HTTP "+r.status+": "+detail);}
    const json=await r.json();
    if(!Array.isArray(json.nfts))throw Error("Unexpected OpenSea response");
    const byId=new Map(json.nfts.map(n=>[Number(n.identifier),Number(n.rarity?.rank)]));
    for(const i of identifiers){const id=Number(i.token_id),rank=byId.get(id);if(Number.isSafeInteger(rank)&&rank>0&&rank<=4040)ranks.push([id,rank]);else missing.push(id);}
    if(offset===first&&!ranks.length)throw Error("No OpenSea numeric rarity ranks returned");
   }
   const data={part,ranks,missing,total:3896,source:"OpenSea NFT rarity.rank",checkedAt:Date.now()};
   await env.MORPHS.put(key,JSON.stringify(data));
   return response(data);
  }catch(e){const data={part,error:String(e.message||"Rank import failed"),checkedAt:Date.now()};await env.MORPHS.put(key,JSON.stringify(data),{expirationTtl:3600});return response(data,503);}
 })();
 rankImports.set(part,job);
 try{return await job;}finally{rankImports.delete(part);}
}

export default {
 async fetch(request,env,ctx){
  const url=new URL(request.url), path=url.pathname;
  const legacy=path==="/morphs"||path==="/allMorphs"||path==="/saveMorph";
  if(request.method==="OPTIONS")return response({},200,legacy);
  try{
   if(request.method==="GET"&&path==="/v2/rarity-snapshot")return await publicRankSnapshot(url,env);
   if(request.method==="GET"&&path==="/v2/profiles")return await listProfiles(url,env);
   if(request.method==="GET"&&path==="/v2/sales")return await publicMarket(request,env,ctx);
   if(request.method==="GET"&&path==="/v2/top-holders")return await publicTopHolders(request,env,ctx);
   if(request.method==="GET"&&path==="/v2/activity")return await publicActivity(url,env);
   if(request.method==="GET"&&path==="/v2/soft-claim")return await publicSoftClaim(url,env);
   if(request.method==="POST"&&path==="/v2/soft-claim")return await saveSoftClaim(request,env);
   if(request.method==="GET"&&path==="/v2/health")return response({ok:true,version:2,algorithm:ALGO});
   if(request.method==="GET"&&path==="/v2/morph-index")return await publicMorphIndex(env);
   if(request.method==="GET"&&path==="/v2/morphs"){
    const raw=url.searchParams.get("tokens")||"";
    if(!/^\d+(,\d+)*$/.test(raw)||raw.length>100)fail("Supply a comma-separated list of token IDs.");
    const ids=[...new Set(raw.split(",").map(Number))];
    if(ids.length>16||ids.some(id=>!isId(id)))fail("Supply up to 16 valid frog IDs.");
    const records=await Promise.all(ids.map(async id=>await latest(env,id)||await newestRevision(env,id)));
    return response({morphs:records.filter(Boolean)});
   }
   if(request.method==="POST"&&path==="/v2/morph")return await saveMorph(request,env);
   if(request.method==="POST"&&path==="/saveMorph")return response({error:"Legacy morph saves are disabled. Use the verified Fresh Frogs morph flow."},410,true);
   // Preserve legacy read access without exposing v2 signatures or touching old data.
   if(request.method==="GET"&&path==="/morphs"){
    const address=(url.searchParams.get("address")||"").toLowerCase();
    if(!isAddress(address))return response({error:"Invalid address"},400,true);
    const stored=await env.MORPHS.get(address,"json");
    return response({morphs:Array.isArray(stored)?stored:[]},200,true);
   }
   if(request.method==="GET"&&path==="/allMorphs"){
    const n=Number(url.searchParams.get("limit")||50),limit=Number.isFinite(n)?Math.min(25,Math.max(1,Math.floor(n))):25;
    const listed=await env.MORPHS.list({limit,cursor:url.searchParams.get("cursor")||undefined,prefix:"0x"});
    const groups=await Promise.all(listed.keys.filter(k=>isAddress(k.name.toLowerCase())).map(async k=>{const data=await env.MORPHS.get(k.name,"json");return Array.isArray(data)?data.filter(m=>m&&typeof m==="object").map(m=>({...m,address:k.name.toLowerCase()})):[];}));
    return response({morphs:groups.flat(),cursor:listed.cursor||null,list_complete:listed.list_complete},200,true);
   }
   return response({error:"Not found"},404,legacy);
  }catch(error){return response({error:error.status?error.message:"Morph storage is temporarily unavailable."},error.status||503,legacy);}
 }
};