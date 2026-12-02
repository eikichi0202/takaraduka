/* Dependency-free supplemental estimates. No scoring, RNG or rank mutation. */
(function(root,factory){
  const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
  else root.RacingEvolution=api;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const VERSION='evolution-20261202-r1';
  const finite=x=>typeof x==='number'&&Number.isFinite(x);
  const num=x=>x===null||x===undefined||x===''?null:Number.isFinite(Number(x))?Number(x):null;
  function validDate(x){
    const s=String(x||'');if(!/^\d{8}$/.test(s))return false;
    const d=new Date(Date.UTC(+s.slice(0,4),+s.slice(4,6)-1,+s.slice(6,8)));
    return d.getUTCFullYear()===+s.slice(0,4)&&d.getUTCMonth()+1===+s.slice(4,6)&&d.getUTCDate()===+s.slice(6,8);
  }
  const ordinal=x=>Date.UTC(+String(x).slice(0,4),+String(x).slice(4,6)-1,+String(x).slice(6,8))/86400000;
  const band=d=>d<=1400?'short':d<=1800?'mile':d<=2200?'middle':'long';
  const ageBand=a=>a===2?'2':a===3?'3':a>=4?'4plus':'unknown';
  function near(surface,d,p){
    // Adapter supplies the current engine's exact distance rule in production.
    const windows={2000:[1800,2400],2400:[2000,3000],3000:[2400,3360]};
    if(surface===0&&windows[d])return p>=windows[d][0]&&p<=windows[d][1];
    return Math.abs(d-p)<=Math.max(200,d*.12);
  }
  function unknownProfile(c){
    const date=String(c.date||''),surface=c.surface,d=num(c.distance),id=String(c.horseId||'');
    const base={version:VERSION,type:'input_missing',label:'未知条件：入力を確認',knownStarts:0,surfaceStarts:0,nearStarts:0,recentValidStarts:0,lastPriorDate:null,directPoints:0,historyScope:'2021年以降の収録戦歴内。未収録期間は推測しない'};
    if(!validDate(date)||!id||![0,1].includes(surface)||!finite(d)||d<=0)return base;
    if(c.debut)return {...base,type:'debut',label:'新馬：走歴による判定対象外'};
    const past=(c.records||[]).filter(r=>validDate(r[0])&&String(r[0])<date&&[0,1].includes(r[2]));
    const same=past.filter(r=>r[2]===surface),close=same.filter(r=>(c.near||near)(surface,d,r[3]));
    const recent=close.filter(r=>ordinal(date)-ordinal(r[0])<=365&&[r[6],r[7]].some(v=>num(v)!==null&&num(v)>0));
    const counts={knownStarts:past.length,surfaceStarts:same.length,nearStarts:close.length,recentValidStarts:recent.length,lastPriorDate:past.length?Math.max(...past.map(r=>+r[0])):null};
    let type='known',label='収録戦歴に近条件の有効指数あり';
    if(!past.length){type='history_missing';label='未知条件：収録内の過去戦歴なし';}
    else if(!same.length){type='surface_unseen';label='未知条件：収録内の同芝ダート実績なし';}
    else if(!close.length){type='distance_unseen';label='未知条件：収録内の近距離実績なし';}
    else if(!recent.length||['U2','U3'].includes(c.evidenceCode)){type='near_index_missing';label='未知条件：近条件の有効指数不足';}
    else if(['U4','U4N','U5','U6'].includes(c.evidenceCode)){type='class_benchmark_missing';label='未知条件：今回クラスの判定材料不足';}
    return {...base,...counts,type,label};
  }
  function unknownKeys(c,type){
    const broad=[c.surface,band(c.distance),c.class||'unknown',ageBand(c.age)].join('|');
    return [broad+'|'+type,broad];
  }
  function wilson(y,n,z=1.96){
    if(!n)return [0,1];const p=y/n,z2=z*z,den=1+z2/n;
    const mid=(p+z2/(2*n))/den,r=z*Math.sqrt(p*(1-p)/n+z2/(4*n*n))/den;
    return [Math.max(0,mid-r),Math.min(1,mid+r)];
  }
  function supportedSnapshot(db,date){return !!db&&validDate(date)&&validDate(db.through)&&String(db.through)<String(date);}
  function unknownEvidence(profile,c,db){
    const neutral={label:'未知条件：判断保留',reason:'類似例の時点別集計なし',n:0,horses:0,rate:null,comparisonRate:null,lift:null,scope:'',through:null};
    if(profile.type==='known')return {...neutral,label:'近条件実績あり',reason:'未知条件の支持判定対象外'};
    if(!['surface_unseen','distance_unseen','near_index_missing'].includes(profile.type))return {...neutral,reason:'入力・収録不足または新馬。好転を推定しない'};
    if(!supportedSnapshot(db,String(c.date)))return neutral;
    const [key,parent]=unknownKeys(c,profile.type),g=db.groups?.[key],p=db.groups?.[parent];
    if(!g||!p)return {...neutral,through:db.through};
    // Compare with the disjoint, known-condition complement in the same stratum.
    const ref=db.groups[parent+'|known'];
    const out={...neutral,n:g.n,horses:g.horses,rate:g.y/g.n,comparisonRate:ref?.n?ref.y/ref.n:null,scope:key,through:db.through};
    if(!ref||g.n<100||g.horses<30||g.dates<20||ref.n<100||ref.horses<30)return {...out,reason:'件数・実馬数・日数の支持不足'};
    const lift=out.rate-out.comparisonRate;
    // Conservative reference ranges; repeated rides of one horse are not n
    // independent observations. This remains descriptive, not causal evidence.
    const gn=Math.min(g.n,g.horses,g.dates),rn=Math.min(ref.n,ref.horses,ref.dates);
    const support=wilson(out.rate*gn,gn)[0]>wilson(out.comparisonRate*rn,rn)[1];
    return {...out,lift,label:support?'未知条件：類似例の好走支持（参考）':'未知条件：判断保留',reason:support?'同じ芝ダート・距離帯・クラス・年齢区分の既知条件群との比較。因果効果ではない':'比較の不確かさが残る。低能力・不適性とは扱わない'};
  }
  function normalize(p){const a=p.map(x=>finite(x)&&x>0?x:0),s=a.reduce((x,y)=>x+y,0);return s?a.map(x=>x/s):[1/3,1/3,1/3];}
  function paceKeys(c){
    const base=[c.surface,band(c.distance)].join('|'),course=[c.venue,c.surface,c.distance,c.layout||''].join('|');
    const pressure=c.escape<.75?'low':c.escape<1.75?'mid':'high';
    const front=c.frontFraction<.28?'low':c.frontFraction<.58?'mid':'high';
    const unknown=c.unknownFraction>=.5?'many':'few',size=c.field<=8?'small':c.field>=16?'large':'mid';
    return ['all',base,base+'|'+c.class,course,course+'|'+c.going,base+'|'+c.class+'|'+pressure+'|'+front+'|'+unknown+'|'+size];
  }
  function paceCandidate(c,db,baseline){
    const fallback={version:VERSION,status:'untrained',probabilities:normalize(baseline),scope:'',n:0,through:null,applied:false,reason:'学習DB未作成。現行ペースを維持'};
    if(!supportedSnapshot(db,String(c.date)))return {...fallback,status:db?'date_guard':'untrained',reason:db?'対象日より前の学習DBがない。現行ペースを維持':fallback.reason};
    if(![0,1].includes(c.surface)||!finite(c.distance)||!finite(c.escape)||!finite(c.frontFraction)||!finite(c.unknownFraction)||c.field<1)return {...fallback,status:'invalid_context'};
    let p=[1/3,1/3,1/3],scope='',n=0;
    for(const key of paceKeys(c)){
      const a=db.counts?.[key];if(!a)continue;const total=a.reduce((x,y)=>x+y,0);if(total<30)continue;
      const alpha=key==='all'?6:100;p=a.map((v,i)=>(v+alpha*p[i])/(total+alpha));scope=key;n=total;
    }
    if(!scope)return fallback;
    return {...fallback,status:'shadow',probabilities:normalize(p),scope,n,through:db.through,reason:db.decision==='retain_current_no_supported_improvement'?'時系列比較で改善未確認。比較記録のみ・現行ペースを維持':'比較用候補。時系列・5000回比較が完了するまで現行ペースを維持'};
  }
  const identity=(rows,status)=>({status,applied:false,rows:rows.map(r=>({...r,calibrated:[...r.raw]}))});
  function calibrateRace(rows,model,c){
    // One shared temperature preserves all three inclusion-mass identities.
    if(!model?.ready)return identity(rows,'untrained');
    if(!supportedSnapshot(model,String(c.date)))return identity(rows,'date_guard');
    if(model.engine!==c.engine||model.build!==c.build)return identity(rows,'build_mismatch');
    if(!rows.length||rows.some(r=>r.raw.length!==3||r.raw.some(x=>!finite(x)||x<0||x>1)||r.raw[0]>r.raw[1]||r.raw[1]>r.raw[2]))return identity(rows,'invalid_probabilities');
    const n=rows.length,targets=[1,Math.min(2,n),Math.min(3,n)];
    if(targets.some((target,j)=>Math.abs(rows.reduce((s,r)=>s+r.raw[j],0)-target)>1e-7))return identity(rows,'invalid_mass');
    const t=model.temperature;if(!finite(t)||t<.5||t>2)return identity(rows,'invalid_model');
    const eps=1e-9,logit=p=>Math.log(Math.min(1-eps,Math.max(eps,p))/(1-Math.min(1-eps,Math.max(eps,p))));
    const sigmoid=x=>1/(1+Math.exp(-x));
    const logits=rows.map(r=>r.raw.map(p=>logit(p)/t));
    const cols=targets.map((target,j)=>{
      if(target===n)return rows.map(()=>1);
      let lo=-80,hi=80;
      for(let k=0;k<100;k++){const m=(lo+hi)/2,s=logits.reduce((v,r)=>v+sigmoid(r[j]+m),0);if(s>target)hi=m;else lo=m;}
      return logits.map(r=>sigmoid(r[j]+(lo+hi)/2));
    });
    const result=rows.map((r,i)=>({...r,calibrated:cols.map(v=>v[i])}));
    // Reject rather than repairing a crossing with unrelated per-horse clipping.
    if(result.some(r=>r.calibrated[0]>r.calibrated[1]+1e-9||r.calibrated[1]>r.calibrated[2]+1e-9))return identity(rows,'order_guard');
    return {status:'calibrated_supplement',applied:true,rows:result,through:model.through,temperature:t};
  }
  return {VERSION,num,validDate,ordinal,band,ageBand,near,unknownProfile,unknownKeys,unknownEvidence,paceKeys,paceCandidate,normalize,calibrateRace,supportedSnapshot,wilson};
});
