// The evening passage. Author-side geometry only. The reader knows nothing about locks.
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createShow} from '../show.mjs';

const palette={
  sky:['#101d45','#253f76','#7263a0','#da8193','#ffad75','#ffc884'],
  dusk:['#ffdd8f','#fb9164'], cloud:'#c07c9d', sun:'#fff3ae', light:'#ffdc81',
  far:'#8e638a', ridge:'#664e7b', mid:'#42446f', shore:'#252e52', dark:'#101f36',
  night:'#0b172a', stone:'#31496a', rock:'#1a304a', slate:'#516988',
  iron:'#314c66', edge:'#7893a9', brass:'#f5ab55', cream:'#fff0c8',
  canal:['#50dbcc','#2199ac','#17628a','#163b66'], surface:'#99fff1',
  current:'#40d4d7', flow:'#74ffea', low:'#77ebe1', high:'#ffe18d',
  red:'#f6603d', shadow:'#a92e31', white:'#fff7dd', hull:'#152438',
  wall:['#415372','#192e49'], bottom:['#122239','#0c182c'],
};
const duration=34000, rise=112, low=394, high=low-rise, floor=482;
const tracks={};
function track(name,keys,curve='smooth',period){
  tracks[name]={keys,...(curve==='linear'?{}:{curve}),...(period?{period}:{})};
  return name;
}
const trip=track('passage',[0,151,5500,592,19600,592,24900,1048]);
const lift=track('level',[0,0,9400,0,15100,4,27900,4,32900,0]);
const left=track('lower-gate',[0,0,5600,0,8000,1]);
const right=track('upper-gate',[0,1,16600,1,18900,0,25000,0,27000,1]);
const fill=track('inlet',[0,0,8600,0,9400,1,15100,1,15900,0]);
const drain=track('outlet',[0,0,27100,0,27900,1,32900,1,33700,0]);
const filling=track('filling',[9200,0,9660,1,14600,1,15200,0]);
const draining=track('draining',[27800,0,28200,1,32400,1,33000,0]);
const wake=track('wake',[0,0,850,1,4500,1,5500,0,19600,0,20300,1,23800,1,24900,0]);
const flow=track('stream',[0,0,700,-32],'linear',700);
const bob=track('bob',[0,0,1350,-2,2700,0,4050,1,5400,0],'smooth',5400);
const wind=track('wind',[0,-8,14000,9,28000,-8],'smooth',28000);
const pulse=track('pulse',[0,.2,1900,1,3800,.2],'smooth',3800);
const swell=track('swell',[0,-5,1800,6,3600,-5],'smooth',3600);
const green=track('admit',[0,1,5600,0],'step');
const clear=track('depart',[0,0,18900,1,25000,0],'step');
const moving=[lift,-28,low];
const boatY=track('boat-level',[0,low,9400,low,15100,high]);
const gauge=track('gauge-visibility',[0,1,19000,1,19500,0,24100,0,24700,1]);
const upperLabel=track('upper-visibility',[0,1,18800,1,19300,0,24800,0,25400,1]);

const art=[];
const xy=n=>Math.round(n*10)/10;
let seed=27;
function rnd(){seed=(1664525*seed+1013904223)>>>0;return seed/4294967296}
const range=(min,max)=>xy(min+(max-min)*rnd());
const path=(path,fill,props)=>({path,...(fill?{fill}:{}),...props});
const box=(x,y,w,h)=>'M'+x+' '+y+'h'+w+'v'+h+'h'+(-w)+'Z';
const rect=(x,y,w,h,c,props)=>path(box(x,y,w,h),c,props);
const line=(d,stroke,width=1,props)=>path(d,null,{stroke,width,...props});
const circle=(x,y,r)=>'M'+(x-r)+' '+y+'a'+r+' '+r+' 0 1 0 '+(2*r)+' 0a'+r+' '+r+' 0 1 0 '+(-2*r)+' 0Z';
const disk=(x,y,r,c,props)=>path(circle(x,y,r),c,props);
const group=(group,props)=>({group,...props});
const text=(x,y,text,size,fill='white',props)=>({text,x,y,size,fill,weight:600,...props});
const many=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
const push=(...objects)=>art.push(...objects);

function landscape(){
  push(rect(0,0,1200,330,'sky'));
  // Stars in the high sky, with the brightest on a separate phase.
  const stars=()=>many(74,()=>box(range(0,1200),range(0,128),range(.6,2),1.2));
  push(path(stars(),'white',{opacity:.48}),path(stars(),'sun',{opacity:pulse}));
  const sunX=993,sunY=140;
  for(const [r,a] of [[152,.05],[115,.09],[88,.12],[72,.18]])
    push(disk(sunX,sunY,r,'light',{opacity:a}));
  push(disk(sunX,sunY,60,'sun',{id:'sun'}));
  const clouds=(x,y,s,color)=>{
    const shape='M0 0l32 -5 19 1 18 -6 22 1 16 -7 33 0 17 8 37 2 28 6Z';
    return group([path(shape,color),rect(35,5,140,1.4,color),rect(171,9,37,1,color)],
      {x,y,sx:s,sy:s});
  };
  push(group([clouds(643,101,.62,'cloud'),clouds(997,79,1.16,'cloud'),clouds(473,161,1.17,'#ed9396'),
    clouds(52,174,.85,'#df8b9b'),clouds(785,207,.61,'#ffb378'),
    clouds(951,153,.82,'#f49b8e')],{x:wind,opacity:.8}));
  push(path(many(31,()=>box(range(-50,1180),range(149,219),range(9,110),range(.6,1.8))),'cream',{opacity:.4,x:[wind,-1,0]}));
  // Broad silhouettes with warm facets on the sunward slopes.
  push(path('M0 195L62 213 117 206 205 232 290 186 319 190 342 208 394 193 437 204 508 157 527 161 549 148 586 179 614 183 667 216 692 207 737 221 787 207 857 230 941 209 982 222 1086 177 1190 211 1200 184V365H0Z','far'),
    path('M554 185L549 148 586 179 614 183 666 216 623 202 592 202 575 186 583 205ZM508 157L526 162 481 201ZM290 186L319 190 339 210 316 200ZM1086 177L1052 198 1075 192Z','#f0a08e'),
    path('M0 191L57 198 111 229 147 236 248 213 314 237 378 218 430 197 476 216 532 186 557 204 574 199 605 224 646 216 735 238 792 222 834 243 934 233 1008 202 1037 209 1117 164 1165 177 1200 161V382H0Z','ridge'),
    path('M0 235L82 249 139 242 183 257 262 245 312 259 417 226 468 239 517 227 559 236 612 229 705 252 819 244 879 254 968 231 1029 224 1132 180 1200 183V402H0Z','mid'));
  for(const [x,y,s] of [[704,150,.7],[742,136,1],[772,156,.67],[792,131,.58]]){
    push(group([line('M-12 -3 Q-4 -5 0 1 Q5 -6 12 -5','shore',2.4)],{x:[wind,1,x],y:[bob,s*1.6,y],sx:s,sy:s}));
  }
  // Railway arches on the far bank.
  push(rect(26,237,411,6,'shore'),line('M28 236H400','brass',1.5),
    path(many(8,i=>'M'+(31+48*i)+' 296v-54h48v54h-4v-29a20 20 0 0 0 -40 0v29Z'),'shore'));
  function fir(x,y,h) {
    const w=xy(h*.22);
    return 'M'+x+' '+(y-h)+'l'+xy(w*.57)+' '+xy(h*.43)+'h-'+xy(w*.22)+'l'+xy(w*.44)+' '+xy(h*.27)+
      'h-'+xy(w*.29)+'L'+xy(x+w)+' '+y+'H'+xy(x-w)+'l'+xy(.48*w)+' -'+xy(h*.3)+'h-'+xy(.27*w)+
      'l'+xy(.45*w)+' -'+xy(.27*h)+'h-'+xy(.22*w)+'Z';
  }
  const copse=(x,y,w,max,n,c)=>path(many(n,()=>fir(range(x,x+w),y,Math.round(range(max*.22,max)))),c);
  push(copse(0,309,340,74,43,'shore'),copse(324,297,482,50,59,'shore'),copse(905,269,295,49,32,'shore'),
    rect(0,292,926,112,'shore'),rect(860,266,340,32,'shore'));
  function house(x,y,w,h,body,roof) {
    const pediment='M-4 0L'+xy(w*.28)+' -'+xy(w*.26)+'H'+xy(w*.78)+'L'+(w+4)+' 0Z';
    return group([rect(0,0,w,h,body),rect(w*.57,-h*.54,5,h*.54,body),
      path(pediment,roof),line('M-4 0H'+(w+4),'dark',2),
      path(many(3,i=>box(xy(w*(.1+.3*i)),4,xy(w*.17),xy(h*.38))),'light'),
      rect(xy(w*.74),xy(h*.45),xy(w*.15),xy(h*.55),'dark')],{x,y});
  }
  for(const [x,y,w] of [[155,268,36],[196,265,46],[236,276,40],[436,270,43],[478,280,37],[525,263,60],[604,281,41],[680,264,44],[716,257,55],[780,269,42]]){
    push(house(x,y,w,Math.round(w*.63),'mid','shore'));
  }
  // The headland and lock keeper's signal house.
  push(copse(1012,263,190,103,23,'shore'),copse(1126,265,88,146,11,'dark'),
    copse(0,334,160,119,19,'dark'),copse(227,328,142,88,12,'dark'),
    path('M0 306Q110 294 186 313L263 298L371 311L554 297L729 299L883 277L905 310H0Z','dark'),
    path('M0 325H332V410H0Z','rock'),rect(0,323,345,7,'stone'),
    path(many(21,i=>box(i*16,330,3,68)),'dark',{opacity:.5}),
    path('M868 270L945 255 1171 247 1200 249V300H868Z','dark'));
  push(group([
    rect(-7,1,88,49,'#914845'),rect(47,4,34,46,'#632f41'),
    rect(53,-26,11,39,'#632f41'),rect(50,-28,17,5,'dark'),
    path('M-17 4L5 -19H69L90 4Z','dark'),path('M-16 3L6 -19H48L33 3Z','#ca6549'),
    line('M-14 4H88','brass',2),
    rect(1,10,14,19,'light'),rect(22,10,14,19,'light'),rect(55,10,15,19,'brass'),
    line('M8 11V29M29 11V29M1 18H36M62 10V29M54 18H70','shadow',2),
    rect(14,32,14,18,'dark'),rect(0,46,74,4,'dark'),
    line('M-23 51H100M-4 51V37H92V51M82 37V51M51 37V51','dark',3),
    line('M-20 54H93','brass',1.6)
  ],{id:'keeper',x:1033,y:205}));
  push(group([line('M0 0V-66','dark',3),path('M1 -65l39 6 -39 7Z','red'),disk(0,-68,2,'brass')],{x:1004,y:256}));
  // A low wall behind the lock, just above the highest waterline.
  push(rect(302,273,580,221,'wall'),rect(306,269,583,9,'edge'),rect(304,277,585,3,'dark'),
    path(many(6,i=>'M310 '+(295+i*19)+'h568')+many(52,i=>'M'+(320+(i%9)*63+(Math.floor(i/9)%2)*28)+' '+(277+Math.floor(i/9)*19)+'v17'),'none',{stroke:'dark',opacity:.38,width:1.5}),
    line('M350 266V246H833V267M349 256H835'+many(15,i=>'M'+(360+i*32)+' 246v22'),'dark',2),
    line('M0 321H316M330 270H855M909 262H1200','brass',1.8),
    path(many(13,i=>box(900+i*25,265,14,3)),'light',{opacity:.75}));
}

function water(x,w,y,depth,n){
  const spark=many(n,()=>box(range(-20,w),range(3,14),range(5,35),range(.7,1.8)));
  const deep=many(n,()=>box(range(-55,w),range(15,86),range(6,70),range(.7,1.4)));
  return group([
    rect(-1,0,w+2,depth,'canal'),
    rect(-1,0,w+2,3,'surface'),
    path(spark,'surface',{x:swell,opacity:.85}),
    path(deep,'current',{x:[swell,-1,0],opacity:.27}),
    path(many(Math.ceil(n/3),()=>circle(range(2,w),range(25,84),1)),'surface',{y:bob,opacity:.48}),
    path(many(Math.ceil(n/2),()=>box(range(0,w),range(0,8),range(5,25),1)),'cream',{x:bob,opacity:pulse})
  ],{x,y,clip:box(0,0,w,depth)});
}

function gate(x,open,go,rightSide){
  // Vertical section through gates that retract into pockets below the sill.
  const body=[
    rect(-13,0,26,226,'dark'),rect(-9,0,18,221,'iron'),
    path(many(7,i=>'M-9 '+(5+i*30)+'h18l-18 25h18'),'none',{stroke:'edge',width:3}),
    rect(-14,-4,28,8,'brass'),path('M-10 3l6 -6M3 3l6 -6',null,{stroke:'dark',width:4}),
    line('M-11 0V218','cream',1.4)
  ];
  return group([
    rect(-19,0,38,235,'dark',{opacity:.54}),rect(-19,-8,38,14,'slate'),
    rect(-24,-9,48,5,'edge'),
    group(body,{y:[open,-222,222],id:(rightSide?'upper':'lower')+'-door'}),
    line('M0 -10V-60','dark',6),
    rect(-12,-63,24,36,'dark'),rect(-8,-59,16,28,'iron'),
    disk(0,-52,5,'red'),disk(0,-38,5,'night'),
    group([disk(0,-52,5,'night'),disk(0,-38,5,'flow')],{opacity:go}),
    group([disk(0,-52,11,'red',{opacity:.22}),disk(0,-52,4,'#ffaf7a')],{opacity:[go,-1,1]}),
    disk(0,-38,10,'flow',{opacity:[go,.26,0]}),
    line('M-14 -64H14','brass',3)
  ],{x,y:260});
}

function vessel(){
  // Everything below the mast is drawn in boat coordinates. The waterline is y=0.
  return group([
    group([
      path('M-106 -4Q-142 -13 -193 1L-101 4Z','surface',{opacity:.75}),
      line('M-172 6h66M-112 -6l-37 3M85 2l50 -6','cream',2,{x:swell}),
      path('M108 0Q122 -10 142 -10L132 -7L149 -7L129 -2Z','surface')
    ],{opacity:wake}),
    rect(-97,-39,187,17,'dark'),
    rect(-67,-59,108,27,'cream'),rect(-67,-57,108,3,'brass'),
    path('M-67 -59H8V-36H-67ZM-83 -36V-58H-77V-36Z','red'),
    rect(-60,-53,51,13,'hull'),
    path(many(4,i=>box(-58+i*12,-51,9,8)),'light'),
    rect(-46,-93,15,31,'red'),rect(-47,-95,17,9,'hull'),rect(-46,-82,15,4,'white'),
    rect(-60,-64,23,8,'dark'),
    rect(-18,-87,64,52,'cream'),rect(-22,-89,73,6,'hull'),
    rect(-14,-79,57,19,'dark'),rect(-10,-77,14,14,'light'),rect(8,-77,14,14,'brass'),
    path('M26 -77H40L42 -63H26Z','light'),rect(-19,-60,67,4,'red'),
    line('M-10 -52H34M-8 -48H30','edge',2),
    line('M11 -91V-129M-6 -109H27M-10 -91L11 -117L38 -91','hull',2),
    path('M10 -126l-31 6 31 5Z','red'),disk(11,-130,2.4,'light'),
    line('M51 -39V-54H104V-39M62 -54V-39M77 -54V-39M90 -54V-39M-108 -40V-55H-91V-38','hull',2),
    line('M-101 -39L-99 -65L-44 -95M44 -87L105 -48','hull',1.3),
    path('M-117 -36Q-5 -32 123 -46L108 -12Q98 4 77 9H-94L-110 -9Z','hull'),
    path('M-114 -31Q-8 -25 119 -40L107 -12L-107 -5Z','red'),
    path('M-104 -5L106 -13L96 0H-101Z','shadow'),
    line('M-115 -34Q0 -29 121 -44','white',3),
    line('M-89 -5L103 -12','brass',2),
    line('M-92 -18H-50','cream',2),
    text(55,-19,'SISU',12,'white',{weight:800}),
    disk(99,-28,3,'hull'),
    ...[-73,-27,23].map((x,i)=>group([
      line('M0 -35V-22','cream',2),disk(0,-18,9,'dark'),disk(0,-18,6,'iron'),disk(0,-18,4,'dark')
    ],{x,y:-i})),
    line('M-87 6H68M78 4h13','surface',2.4),
    disk(107,-56,3,'cream'),disk(107,-56,7,'light',{opacity:[pulse,.36,0]})
  ],{id:'sisu',y:bob});
}

function underground(){
  push(rect(0,floor,1200,600-floor,'bottom'),
    path(many(200,()=>box(range(0,1200),range(floor,599),range(1,14),1.5)),'stone',{opacity:.42}),
    rect(0,floor-3,1200,6,'edge'),
    line('M0 485H1200','stone',2),
    path(many(39,i=>'M'+(i*32)+' 488l-10 10'),null,{stroke:'slate',opacity:.55,width:2}));
  function pipe(d,x,flowTrack,open,side){
    push(line(d,'iron',29),line(d,'night',24),line(d,'#285875',15),
      group([line(d,'current',14),line(d,'white',4,{dash:[10,22],offset:flow})],{opacity:flowTrack}),
      group([
        disk(0,0,20,'dark'),disk(0,0,18,'brass'),disk(0,0,15,'night'),
        line('M-12 0H12','flow',7,{opacity:open}),
        group([line('M0 -13V13','cream',5),disk(0,0,4,'brass')],{turn:[open,90,0]})
      ],{x,y:536,id:side+'-valve'}));
  }
  pipe('M470 458V505Q470 536 439 536H188Q157 536 157 505V458',320,draining,drain,'drain');
  pipe('M1043 423V505Q1043 536 1012 536H761Q730 536 730 505V458',880,filling,fill,'supply');
  for(const x of [157,470,730,1043]){
    const y=x===1043?422:457;
    push(rect(x-17,y,34,7,'iron'),line('M'+(x-17)+' '+y+'h34','edge',2));
  }
  function jet(x,k){
    push(group([line('M0 -1V-45M-8 -4l-10 -21M8 -4l10 -21','surface',3,
      {dash:[3,13],offset:flow}),path(many(8,()=>circle(range(-15,15),range(-37,1),2)),'white',{y:swell,opacity:pulse})],{opacity:k,x,y:453}));
  }
  jet(730,filling);jet(157,draining);
}

function labels(){
  const center={align:'middle'};
  push(group([
    text(155,440,'Lower canal',22,'white',center),
    text(1044,386,'Upper canal',22,'white',center),
    text(595,458,'Chamber',23,'white',center),
    text(320,582,'Drain valve',19,'cream',center),
    text(880,582,'Fill valve',19,'cream',center),
    // Gauge ticks and pointer are independent of the boat.
    group([line('M796 282V394'+many(9,i=>'M796 '+(282+14*i)+'h'+(i%2?-6:-12)),'cream',2),
    group([
      path('M781 0L769 -9V-15H697V15H769V9Z','night'),
      text(733,7,'{} m',20,'light',{value:lift,align:'middle',weight:700})
    ],{y:moving,id:'gauge'})],{opacity:gauge}),
    ...[320,880].map((x,i)=>group([
      path('M-61 -16H61Q67 -16 67 -10V8Q67 14 61 14H-61Q-67 14 -67 8V-10Q-67 -16 -61 -16Z','night',{opacity:.93}),
      text(0,5,i?'Upper gate':'Lower gate',18,'white',center),
      line('M0 14V27','white',1.7)
    ],{x,y:163,opacity:i?upperLabel:1,id:i?'upper-label':'lower-label'}))
  ],{note:true}));
}
landscape();
push(water(0,320,low,floor-low+2,34),water(320,560,moving,202,56),water(880,320,high,202,39));
push(gate(320,left,green,false),gate(880,right,clear,true));
push(group([vessel()],{x:trip,y:boatY,id:'boat'}));
underground();
labels();

export const lock={
  format:'phasepaint.show/1',title:'How a canal lock works',duration,palette,tracks,art,
  areas:[
    {label:'Inspect the lower gate',rect:[248,144,144,48],at:6750},
    {label:'Inspect the upper gate',rect:[808,144,144,48],at:17750},
    {label:'Drag the water level up or down during filling',rect:[688,282,123,112],at:15100,end:9400,axis:'y',smooth:true},
    {label:'See water drain to the lower canal',rect:[242,508,156,84],at:30400},
    {label:'See water enter the chamber',rect:[807,508,146,84],at:12250}
  ],
  cues:[
    {id:'enter',at:0, label:'Enter',title:'How a canal lock works',body:'The boat enters at the lower water level. The closed gate ahead holds back the upper canal.',
      notes:'Follow Sisu upstream. This side view shows a lock with gates that retract below the sill. The clock gives illustration time. A real passage takes much longer.'},
    {id:'seal',at:5500, label:'Close gate',title:'Close the lower gate',body:'With the whole hull inside, the gate rises behind the boat. Both valves stay shut.',
      notes:'The red light tells following boats to wait. Both gates must close before the chamber can fill.'},
    {id:'fill',at:8500, label:'Fill',title:'Let gravity lift the boat',body:'Water flows down from the upper canal. The boat floats up as the chamber fills.',
      notes:'Watch the fill valve on the right. The gauge reads height above the lower canal to the nearest metre. Filling speed is illustrative.'},
    {id:'open',at:16100, label:'Level off',title:'Match the upper canal',body:'The water is level on both sides. The fill valve closes and the upper gate can retract.',
      notes:'The two water surfaces meet four metres above the starting level. The boat has stayed afloat the whole time.'},
    {id:'leave',at:19300, label:'Sail out',title:'Sail out four metres higher',body:'The light turns green. The boat can leave without fighting a current through the gate.',
      notes:'Compare the stern to the lower canal. Both valves are closed.'},
    {id:'reset',at:24900, label:'Drain',title:'Reset the chamber',body:'The upper gate closes. The drain returns water to the lower canal, ready for another boat.',
      notes:'The boat stays on the upper canal. For a downhill crossing, a boat can enter from the upper canal before draining.'}
  ]
};
createShow(lock);
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  writeFileSync(new URL('lock.json',import.meta.url),JSON.stringify(lock)+'\n');
