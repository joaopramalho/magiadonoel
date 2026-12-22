const KEY='noel-attribution'
export function captureAttribution(){
  try{
    if(localStorage.getItem(KEY))return
    const q=new URLSearchParams(location.search)
    const a:Record<string,string>={}
    for(const k of ['utm_source','utm_medium','utm_campaign','utm_content','fbclid']){
      const v=q.get(k); if(v)a[k]=v.slice(0,300)
    }
    if(document.referrer&&new URL(document.referrer).origin!==location.origin)a.referrer=document.referrer
    // First touch wins: persist even direct visits so later UTM-less returns keep origin.
    localStorage.setItem(KEY,JSON.stringify(a))
  }catch{}
}
export function attributionHeader(){
  try{return encodeURIComponent(localStorage.getItem(KEY)||'{}')}catch{return '%7B%7D'}
}
