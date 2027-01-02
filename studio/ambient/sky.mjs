// Pure parts of the ambient page: what the clock and the forecast mean.
export const weathers=['clear','cloud','rain','fog','snow']
/** Minute of the local day. */
export const minuteOf=date=>date.getHours()*60+date.getMinutes()
/** A fixed time from a link such as ?time=18:30, or null. */
export function fixedMinute(text){
  const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(text??'')
  return m?m[1]*60+ +m[2]:null
}
/** WMO weather codes, as Open-Meteo reports them, to the painted weathers. */
export function paintedWeather(code){
  if(!Number.isInteger(code)||code<0||code>99)throw Error('The forecast could not be read.')
  if(code<=1)return 'clear'
  if(code<=3)return 'cloud'
  if(code===45||code===48)return 'fog'
  if((code>=71&&code<=77)||code===85||code===86)return 'snow'
  return code>=51?'rain':'cloud'
}
/** One decimal is about 11 km: enough for weather, too coarse for an address. */
export function forecastUrl(latitude,longitude){
  const url=new URL('https://api.open-meteo.com/v1/forecast')
  url.searchParams.set('latitude',latitude.toFixed(1))
  url.searchParams.set('longitude',longitude.toFixed(1))
  url.searchParams.set('current','weather_code')
  return url
}
