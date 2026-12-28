// North Mole. Keep the individual brush marks editable in the scene lab.
export function beacon(){
  const layers=[]
  const mark=(id,color,...rect)=>layers.push({id,kind:'plate',color:'#'+color,rect})
  const night='191b38', stone='302942',light='ffd482'
  mark('air','303965',0,0,96,48)
  ;['595180','945976','d07872','fdac75'].forEach((c,i)=>mark('sky-'+i,c,0,9+i*5,96,6))
  for(const [x,y,w] of [[5,13,16],[11,12,16],[42,17,18],[76,12,19],[38,21,8]])
    mark('cloud-'+x,'8c5874',x,y,w,1)
  mark('sun',light,25,17,8,10)
  mark('rim',light,24,19,10,6)
  mark('sea','343959',0,29,96,19)
  mark('horizon','ae6a78',0,29,96,1)
  for(let i=0;i<7;i++){
    const w=10+i*2
    layers.push({id:'glint-'+i,kind:'ripple',poses:16,clock:'swell',seed:76+i,color:i<3?'#ffc579':'#b96c6c',rect:[29-w/2,30+2*i,w,1]})
  }
  mark('breakwater',night,53,32,43,3)
  mark('pier',stone,60,30,36,3)
  mark('foot',night,65,26,15,5)
  mark('tower',stone,67,13,11,16)
  mark('sunlit','d77d59',67,13,3,14)
  mark('edge','ffa966',67,13,1,14)
  mark('gallery',night,64,12,17,2)
  mark('lamp-house',stone,67,7,11,5)
  mark('amber','e69346',68,8,9,4)
  mark('roof',night,65,6,15,2)
  mark('pitch',night,68,5,9,1)
  mark('apex',night,71,2,3,3)
  mark('door',night,71,24,3,6)
  mark('slit',light,72,17,1,2)
  layers.push({id:'beam',kind:'pose',clock:'turn',color:'#fff5be',rect:[68,8,2,4],
    path:[0,1,2,4,6,7,6,4,2,1].map(x=>[x,0])})
  for(const x of [70,74])mark('bar-'+x,night,x,8,1,4)
  for(let i=0;i<6;i++)mark('rock-'+i,night,52+i*7,33+i%2,6,2+i%3)
  // A wind signal on the end of the pier. The mast stays rooted while
  // the hinged pennant lifts, folds and briefly holds for the passing beam.
  const bits=rows=>btoa(rows.join('').replaceAll('#','\xff').replaceAll('.','\x00'))
  layers.push({id:'ledge',kind:'mask',color:'#191b38',rect:[54,29,8,3],
    coverage:bits(['......##','....####','.#######'])})
  layers.push({id:'signal',kind:'articulated',clock:'turn',color:'#2d2137',rect:[57,17,7,14],
    joints:[
      {id:'pole',parent:null,pivot:[0,13],path:Array.from({length:6},()=>[0,0,0])},
      {id:'arm',parent:'pole',pivot:[0,6],path:[0,0,3,3,3,0].map(turn=>[0,0,turn])}
    ],parts:[
      {id:'mast',joint:'pole',rect:[0,5,1,9],coverage:bits(['#########'])},
      {id:'flag',joint:'arm',rect:[0,6,7,3],coverage:bits(['#######','..####.','..##...'])}
    ]})
  return {version:2,id:'north-mole',width:96,height:48,
    clocks:[{id:'turn'},{id:'swell'}],layers,
    events:[{id:'passing-light',clock:'turn',start:[2,5],end:[5,12]}]}
}
