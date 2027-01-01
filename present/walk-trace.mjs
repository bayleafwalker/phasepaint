// A walkthrough lives beside the public show in one HTML document. Each row
// describes the pose that became visible, including arbitrary backward jumps.
// Preserve holds between gestures. Interpolating would invent unseen events.
export function walkTrace(duration) {
  const maxMs=180000, maxRows=20000;
  const whole=(n,max)=>Number.isInteger(n) && n>=0 && n<=max;
  function check(t,ms,air,point,labels){
    if(!whole(t,maxMs)||!whole(ms,duration)||!whole(air,1e12)||
       !whole(point,1201*601)||!whole(labels,1))throw Error('Invalid walkthrough position');
  }
  function record(){
    const poses=[];
    function add(t,ms,air,point,labels){
      check(t,ms,air,point,labels);
      const old=poses.at(-1);
      if(old?t<old[0]:t!==0)throw Error('Invalid walkthrough time');
      // When several events land on the same millisecond the last is visible.
      if(old && t===old[0])poses.pop();
      const last=poses.at(-1);
      if(last && ms===last[1] && air===last[2] && point===last[3] && labels===last[4])return true;
      if(poses.length>=maxRows)return false;
      poses.push([t,ms,air,point,labels]);
      return true;
    }
    function finish(end){
      if(!poses.length || !whole(end,maxMs) || end<poses.at(-1)[0] || !end)
        throw Error('Invalid walkthrough duration');
      const changes=poses.map(([t,ms,air,point,labels],i)=>{
        const [p,m,a,h,l]=poses[i-1]??[0,0,0,0,1];
        const diff=[t-p,ms-m,air-a];
        if(point!==h||labels!==l)diff.push(point);
        if(labels!==l)diff.push(labels);
        return diff;
      });
      return {end,changes};
    }
    return {add,finish};
  }
  function open({end,changes}){
    if(!whole(end,maxMs)||!end||!Array.isArray(changes)||!changes.length||changes.length>maxRows)
      throw Error('Invalid walkthrough duration or length');
    let t=0,ms=0,air=0,point=0,labels=1;
    const poses=changes.map((row,i)=>{
      if(!Array.isArray(row)||row.length<3||row.length>5||!row.every(Number.isSafeInteger)||
        (i===0?row[0]!==0:row[0]<=0) || t+row[0]>end)throw Error('Invalid walkthrough change');
      t+=row[0];ms+=row[1];air+=row[2];
      if(row.length>=4)point=row[3];
      if(row.length===5)labels=row[4];
      check(t,ms,air,point,labels);
      return {t,ms,air,point,labels};
    });
    function at(t){
      if(!whole(t,end))throw Error('Outside the walkthrough');
      let lo=0,hi=poses.length;
      while(hi-lo>1){
        const mid=(lo+hi)>>1;
        if(poses[mid].t>t)hi=mid;
        else lo=mid;
      }
      return poses[lo];
    }
    return {end,at};
  }
  return {record,open,maxMs};
}
