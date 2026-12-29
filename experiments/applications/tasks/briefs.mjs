export const starter={
  version:2,id:'harbour',width:16,height:12,
  clocks:[{id:'tide'},{id:'watch'}],
  layers:[
    {id:'water',kind:'plate',rect:[0,0,16,12],color:'#163c60'},
    {id:'lamp',kind:'pose',rect:[2,4,2,2],clock:'tide',color:'#ffd089',path:[[0,0]]},
    {id:'post',kind:'plate',rect:[8,0,1,12],color:'#392d43'}
  ],
  events:[]
}

export const rules='Return one v2 scene as UTF-8 JSON, at most 2,048 bytes. Use the supplied harbour. Keep its size, id, clock list, water and foreground post. Keep lamp as a 2 × 2 pose. Other than changes explicitly requested, retain its starting rectangle, clock, full coverage and empty event list. Choose any lamp colour with red ≥ 192 and green ≥ 96. Use exactly eight held poses. Coordinates below are absolute top-left pixels, zero-based, with y increasing down. Every pose must fit. Keep the lamp behind the post. Each task starts fresh.'

export const briefs=[
  ['east','Start at (2,4). Go one pixel east each pose on the same row, including behind the post.'],
  ['west','Start at (12,4). Go one pixel west each pose on the same row. Keep the supplied rectangle and use offsets.'],
  ['rise','Start at (3,9). Rise one pixel each pose in the same column.'],
  ['drift','Start at (1,1). Move one pixel east and one pixel down each pose.'],
  ['rest','Travel along row 4 from x=2 to 5. Hold each location for two poses.'],
  ['return','Start at (2,4). Step east four times, then step west until the seam. Keep every step one pixel, including the wrap.'],
  ['orbit','Trace the eight border pixels of the square from (2,4) to (4,6), clockwise from the top left.'],
  ['cutout','Glide east as in the first task. Remove the lower left pixel of the lamp at every pose using exact binary coverage.'],
  ['watch','Use watch instead of tide. Start at (2,4), move two pixels east on poses 2, 4 and 6 (numbering from zero). Hold on odd indices.'],
  ['crossing','Use the return motion. Add only the event dock on tide, active over the last quarter and first eighth of the turn.'],
  ['veiled','Use watch. Glide east one pixel per pose behind the post, remove the lower left lamp pixel at every pose, and add only dock on watch over the last quarter and first eighth.']
].map(([id,brief])=>({id,brief}))
