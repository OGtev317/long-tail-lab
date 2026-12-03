const make=(tag,text)=>Object.assign(document.createElement(tag),text===undefined?{}:{textContent:text});
const date=ms=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'UTC'}).format(ms)+' UTC';
const usd=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD',maximumSignificantDigits:7});

const day=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const clock=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'UTC'});
export function windowLabel(start,end){
  const a=new Date(start*1000),b=new Date(end*1000),first=day.format(a),last=day.format(b);
  return first+' · '+clock.format(a)+'–'+(first===last?'':last+' · ')+clock.format(b)+' UTC';
}

// Use the last observed price at or before publication and the next strictly later sample.
export function bracket(points,time,maxGap){
  const after=points.findIndex(([t])=>t>time);
  if(after<1)return null;
  const before=after-1;
  if(points[after][0]-points[before][0]>maxGap)return null;
  return {before,after};
}
export function storyLink(story){
  const link=make('a');link.className='story-link';
  link.href=story.url;link.target='_blank';link.rel='noopener noreferrer';
  if(story.image){
    const image=make('img');
    image.alt='';image.loading='lazy';image.decoding='async';image.referrerPolicy='no-referrer';
    image.addEventListener('error',()=>image.remove(),{once:true});
    image.src=story.image;link.append(image);
  }
  link.append(make('span',story.title));return link;
}

export function coverageList(data,{name=data.coin,points,days,onSelect,collapsed=false}={}){
  const box=make('section');box.className='related-media';
  box.append(make('h4','In the news · '+name));
  const cutoff=Date.parse(data.retrieved)-(days||7)*86400000;
  const shown=data.stories.filter(s=>s.time>=cutoff).slice(0,5);
  if(!shown.length)box.append(make('p','No matching recent headlines returned for this period.'));
  if(shown.length && points)box.append(make('p','Gold triangles mark publication times with nearby prices. Timing alone cannot explain a price move.'));
  for(const story of shown){
    const item=make('article'), headline=storyLink(story);
    item.append(make('small',story.publisher+' · '+date(story.time)),headline);
    if(points){
      const match=bracket(points,story.time,days==='1'?15*60000:3*3600000);
      if(match){
        const [before,p0]=points[match.before],[after,p1]=points[match.after];
        item.append(make('p','Before or at publication: '+usd(p0)+' at '+date(before)+'. Next sample: '+usd(p1)+' at '+date(after)+'.'));
        const button=make('button','Locate on chart');button.onclick=()=>onSelect(match.before,story);
        item.append(button);
      }else item.append(make('p','Nearby price samples unavailable.'));
    }
    box.append(item);
  }
  box.append(make('small','News via CoinGecko · checked '+date(Date.parse(data.retrieved))));
  if(!collapsed)return box;
  const drawer=make('details');drawer.className='media-drawer';
  drawer.append(make('summary','Related headlines · '+shown.length),box);return drawer;
}
