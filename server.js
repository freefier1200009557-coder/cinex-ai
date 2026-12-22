const crypto=require('crypto'),http=require('http'),fs=require('fs'),path=require('path'),{execFile}=require('child_process');
const KEY=process.env.GEMINI_API_KEY,SYNC=process.env.SYNC_API_KEY,CLIENT=process.env.GOOGLE_CLIENT_ID;
const ADMIN='freefier1200009557@gmail.com',TEXT=process.env.TEXT_MODEL||'gemini-3-flash-preview';
const FREE=!SYNC;
if(!KEY||!CLIENT){console.error('ضع GEMINI_API_KEY و GOOGLE_CLIENT_ID');process.exit(1)}
const OUT=path.join(__dirname,'videos');fs.mkdirSync(OUT,{recursive:true});
const DB=path.join(__dirname,'data.json'),db=fs.existsSync(DB)?JSON.parse(fs.readFileSync(DB)):{users:{}};
const save=()=>fs.writeFileSync(DB,JSON.stringify(db));
const TYPES={'.html':'text/html; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.mp4':'video/mp4','.json':'application/json'};
const jobs={},sessions={},wait=ms=>new Promise(r=>setTimeout(r,ms));
const ff=a=>new Promise((ok,no)=>execFile('ffmpeg',['-y',...a],{maxBuffer:5e7},e=>e?no(e):ok()));
const GEN='https://generativelanguage.googleapis.com/v1beta/';
const GH={'x-goog-api-key':KEY,'Content-Type':'application/json'};
const VOICES={female:['Kore','Aoede','Zephyr'],male:['Puck','Charon','Fenrir']};

async function googleEmail(cred){
  const r=await fetch('https://oauth2.googleapis.com/tokeninfo?id_token='+encodeURIComponent(cred)),p=await r.json();
  const ok=r.ok&&p.aud===CLIENT&&['accounts.google.com','https://accounts.google.com'].includes(p.iss)&&String(p.email_verified)==='true'&&p.exp*1000>Date.now();
  return ok?p.email.toLowerCase():null;
}
async function llm(parts){
  for(let t=0;t<2;t++){
    const r=await fetch(`${GEN}models/${TEXT}:generateContent`,{method:'POST',headers:GH,body:JSON.stringify({contents:[{parts}],generationConfig:{responseMimeType:'application/json'}})});
    const d=await r.json();
    try{return JSON.parse(d.candidates[0].content.parts.map(p=>p.text||'').join('').replace(/```json|```/g,''))}catch{if(t)throw new Error('الذكاء الاصطناعي: '+(d.error?.message||'رد غير مفهوم'))}
  }
}
const REAL='Shot like a high-end feature film on a 35mm anamorphic lens with shallow depth of field, natural motivated lighting, subtle film grain, realistic skin texture with pores and imperfections, natural eye contact, blinking and breathing, subtle micro-expressions, natural body weight and walking gait, realistic cloth and hair physics, consistent face, hands and clothing, handheld camera with slight natural motion. Avoid: plastic or airbrushed skin, cartoon or CGI look, distorted hands, extra fingers, morphing faces, floating or sliding feet, on-screen text, subtitles, logos, watermarks.';
async function clip(chars,text,style){
  const who=chars.map((c,i)=>`${c.name} (${c.look||''}) is the person in <IMAGE_REF_${i}>`).join('. ');
  const r=await fetch(GEN.replace('v1beta/','v1beta/')+'interactions',{method:'POST',headers:GH,
    body:JSON.stringify({model:'gemini-omni-1.2-flash',
      input:[...chars.map(c=>({type:'image',data:c.data,mime_type:c.mime})),{type:'text',text:
        `Photorealistic live-action cinematic scene. ${REAL} Series look: ${style||'naturalistic cinematic color grade'}.${who?' '+who+'. Keep faces identical; images are references, not first frames.':''} No dialogue, no narration, ambient sound only. Scene: ${text}`}],
      response_format:{type:'video',resolution:'1080p',aspect_ratio:'16:9',duration:'10s',delivery:'uri'}})});
  const d=await r.json();
  if(!r.ok)throw new Error(d.error?.message||'خطأ '+r.status);
  const v=(d.steps||[]).flatMap(s=>s.content||[]).find(c=>c.type==='video');
  if(!v)throw new Error('الخدمة رفضت المشهد');
  if(v.data)return Buffer.from(v.data,'base64');
  for(let i=0;i<60;i++){const f=await fetch(v.uri,{headers:{'x-goog-api-key':KEY}});if(f.ok)return Buffer.from(await f.arrayBuffer());await wait(5000)}
  throw new Error('تعذر تنزيل الفيديو');
}
async function tts(text,dir,voice,lang){
  let err;
  for(const m of [process.env.TTS_MODEL||'gemini-3.1-flash-tts-preview','gemini-2.5-flash-preview-tts']){
    const r=await fetch(`${GEN}models/${m}:generateContent`,{method:'POST',headers:GH,body:JSON.stringify({
      contents:[{parts:[{text:`Say clearly and naturally in ${lang==='en'?'English':'Arabic'}${dir?', with this feeling: '+dir:''}: ${text}`}]}],
      generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:voice}}}}})});
    const d=await r.json(),p=d.candidates?.[0]?.content?.parts?.find(x=>x.inlineData);
    if(p)return Buffer.from(p.inlineData.data,'base64');
    err=d.error?.message||'لا يوجد صوت';
  }
  throw new Error('الصوت: '+err);
}
async function lipsync(video,audio){
  const f=new FormData();
  f.append('model','lipsync-2-pro');f.append('options',JSON.stringify({sync_mode:'cut_off'}));
  f.append('video',new Blob([fs.readFileSync(video)],{type:'video/mp4'}),'v.mp4');
  f.append('audio',new Blob([fs.readFileSync(audio)],{type:'audio/mpeg'}),'a.mp3');
  const h={'x-api-key':SYNC},r=await fetch('https://api.sync.so/v2/generate',{method:'POST',headers:h,body:f});
  let d=await r.json();
  if(!r.ok)throw new Error(d.message||'sync '+r.status);
  for(let i=0;i<180;i++){
    await wait(5000);
    d=await(await fetch('https://api.sync.so/v2/generate/'+d.id,{headers:h})).json();
    if(d.status==='COMPLETED')return Buffer.from(await(await fetch(d.outputUrl)).arrayBuffer());
    if(['FAILED','REJECTED'].includes(d.status))throw new Error(d.error||d.status);
  }
  throw new Error('انتهى الوقت');
}
const bible=(c,lang)=>`Characters:\n${c.map(x=>`- ${x.name}: ${x.gender}, ${x.look}`).join('\n')}\nLanguage of all spoken lines: ${lang==='en'?'English':'Arabic'}.`;

async function run(id,{chars,story,lang,episodes,minutes,user}){
  const job=jobs[id],F=n=>path.join(OUT,n),S=Math.round(minutes*6);
  try{
    job.status='الذكاء الاصطناعي بيحلل الصور';
    const an=await llm([...chars.flatMap((c,i)=>[{inlineData:{mimeType:c.mime,data:c.data}},{text:`Image ${i+1} is the character "${c.name}".`}]),
      {text:'For each image in order return a JSON array [{"gender":"female" or "male","look":"short English description of visible age range, hair, clothes"}]. Describe only what is visible; never identify any real person.'}]);
    const cnt={female:0,male:0};
    chars.forEach((c,i)=>{const g=an[i]?.gender==='female'?'female':'male';c.gender=g;c.look=an[i]?.look||'';c.voice=VOICES[g][cnt[g]++%3]});
    job.status='كتابة خطة الحلقات';
    const plan0=await llm([{text:`Story idea:\n${story}\n\n${bible(chars,lang)}\nWrite an outline of exactly ${episodes} episodes, each ${minutes} minutes, with a strong arc and cliffhangers. Return JSON {\"style\":\"one English sentence fixing the series' cinematography: color palette, lighting, lens, time of day tone, wardrobe continuity\",\"episodes\":[${episodes} strings, each 1-2 sentences, in the story's language]}.`}]);
    const outline=Array.isArray(plan0)?plan0:(plan0.episodes||[]),style=Array.isArray(plan0)?'':(plan0.style||'');
    let prev='';
    for(let e=0;e<episodes;e++){
      if(user!==ADMIN){const u=db.users[user];if(!u||u.quota<1){job.errors.push('رصيد الحلقات خلص');break}u.quota--;save()}
      job.status=`حلقة ${e+1} من ${episodes}: كتابة المشاهد`;
      let shots=await llm([{text:`${bible(chars,lang)}\nFull story: ${story}\nSeason outline:\n${outline.map((o,i)=>`${i+1}. ${o}`).join('\n')}\nPreviously: ${prev||'(start)'}\n\nWrite episode ${e+1}: ${outline[e]}\nReturn a JSON array of exactly ${S} shots, in order, each: {"type":"dialogue"|"action","speaker":"exact character name (dialogue only)","line":"spoken words, max 18 words, simple and very clear (dialogue only)","dir":"how it is said, 2-4 words (dialogue only)","visual":"English description of where they are, how they move (walking, gestures), camera and lighting"}. Mix dialogue and action, keep visuals consistent with earlier shots, and make the voice match each character's gender.`}]);
      shots=(Array.isArray(shots)?shots:[]).filter(s=>s&&s.visual).slice(0,S);
      prev=outline[e];
      if(FREE){
        const t=`حلقة ${e+1}: ${outline[e]}\nطابع التصوير: ${style}\n\n`+shots.map((x,i)=>{const c=chars.find(y=>y.name===x.speaker);return `لقطة ${i+1}\nوصف المشهد (الصقه في Flow): ${x.visual}${x.type==='dialogue'&&x.line?`\nالحوار: ${x.speaker}${x.dir?' ('+x.dir+')':''}: ${x.line}\nنوع الصوت: ${c?c.gender==='female'?'امرأة':'رجل':''}`:''}`}).join('\n\n');
        fs.writeFileSync(F(`${id}-e${e+1}.txt`),t);
        job.episodes.push({n:e+1,shots:[],file:`/videos/${id}-e${e+1}.txt`});
        continue;
      }
      const files=[],ep={n:e+1,shots:[],file:null};job.episodes.push(ep);
      for(let i=0;i<shots.length;i++){
        const s=shots[i],base=`${id}-e${e+1}-${i+1}`,raw=F(base+'-raw.mp4'),mp3=F(base+'.mp3'),out=base+'.mp4';
        job.status=`حلقة ${e+1}/${episodes}، لقطة ${i+1}/${shots.length}`;
        try{
          const c=s.type==='dialogue'&&s.line&&chars.find(x=>x.name===s.speaker);
          let src=raw,voiceOnly=false;
          if(c){
            fs.writeFileSync(mp3+'.pcm',await tts(s.line,s.dir,c.voice,lang));
            await ff(['-f','s16le','-ar','24000','-ac','1','-i',mp3+'.pcm','-t','10','-b:a','192k',mp3]);
            fs.writeFileSync(raw,await clip([c],`${s.visual}. ${c.name} is speaking naturally${s.dir?' ('+s.dir+')':''}, face and mouth clearly visible to the camera, subtle natural head and eyebrow movement.`,style));
            try{src=F(base+'-sync.mp4');fs.writeFileSync(src,await lipsync(raw,mp3))}
            catch(er){job.errors.push(`ح${e+1} ل${i+1}: الشفايف فشلت، اتركب الصوت بس`);src=raw;voiceOnly=true}
          }else{
            fs.writeFileSync(raw,await clip(chars.filter(x=>s.visual.includes(x.name)).slice(0,3),s.visual,style));
          }
          const vf='scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=25,eq=contrast=1.04:saturation=0.96,noise=alls=4:allf=t,vignette=PI/6',enc=['-c:v','libx264','-pix_fmt','yuv420p','-af','loudnorm=I=-16:TP=-1.5:LRA=11','-c:a','aac','-ar','48000','-ac','2'];
          await ff(voiceOnly?['-i',src,'-i',mp3,'-map','0:v','-map','1:a','-shortest','-vf',vf,...enc,F(out)]:['-i',src,'-vf',vf,...enc,F(out)]);
          files.push(out);ep.shots.push('/videos/'+out);
        }catch(er){job.errors.push(`ح${e+1} ل${i+1}: ${er.message}`)}
      }
      if(files.length>1){
        fs.writeFileSync(F(`${id}-e${e+1}.txt`),files.map(f=>`file '${f}'`).join('\n'));
        await ff(['-f','concat','-safe','0','-i',F(`${id}-e${e+1}.txt`),'-c','copy',F(`${id}-e${e+1}.mp4`)]);
        ep.file=`/videos/${id}-e${e+1}.mp4`;
      }
    }
  }catch(er){job.errors.push(er.message)}
  job.done=true;job.status='انتهى';
}
http.createServer((req,res)=>{
  const url=req.url.split('?')[0],json=(c,o)=>{res.writeHead(c,{'Content-Type':'application/json'});res.end(JSON.stringify(o))};
  const me=sessions[(req.headers.authorization||'').slice(7)];
  if(url==='/api/config')return json(200,{clientId:CLIENT});
  if(url.startsWith('/api/')){
    let body='';
    req.on('data',c=>{body+=c;if(body.length>60e6)req.destroy()});
    req.on('end',async()=>{
      try{
        const d=body?JSON.parse(body):{};
        if(url==='/api/login'){
          const email=await googleEmail(String(d.credential||''));
          if(!email)return json(401,{error:'تعذر التحقق من حساب جوجل'});
          if(email!==ADMIN&&!db.users[email])return json(403,{error:'حسابك غير مضاف، اطلب من الأدمن'});
          const t=crypto.randomUUID();sessions[t]=email;
          return json(200,{token:t,email,admin:email===ADMIN,quota:db.users[email]?.quota});
        }
        if(!me)return json(401,{error:'سجّل الدخول'});
        if(url==='/api/admin/users'){
          if(me!==ADMIN)return json(403,{error:'للأدمن فقط'});
          if(req.method==='POST'){
            const e=String(d.email||'').trim().toLowerCase(),q=Math.floor(d.quota);
            if(!/^\S+@\S+\.\S+$/.test(e)||!(q>=0&&q<=1000))return json(400,{error:'بيانات غير صالحة'});
            db.users[e]={quota:q};save();
          }
          return json(200,{users:db.users});
        }
        if(url.startsWith('/api/job/')){const j=jobs[url.slice(9)];return j&&j.user===me?json(200,j):json(404,{error:'غير موجود'})}
        if(url==='/api/create'){
          const admin=me===ADMIN,ep=Math.floor(d.episodes),mn=Number(d.minutes);
          if(!d.consent)return json(400,{error:'أكد موافقة أصحاب الصور'});
          if(!d.chars?.length||d.chars.length>4||!d.chars.every(c=>c.name?.trim()&&c.data)||!d.story?.trim())return json(400,{error:'أضف القصة وشخصية باسمها وصورتها'});
          if(!(ep>=1&&ep<=100)||!(mn>=1&&mn<=8))return json(400,{error:'الحلقات من 1 لـ100 والدقايق من 1 لـ8'});
          if(!admin&&(db.users[me]?.quota||0)<ep)return json(402,{error:'رصيدك '+(db.users[me]?.quota||0)+' حلقة'});
          if(Object.values(jobs).some(j=>j.user===me&&!j.done))return json(429,{error:'عندك فيديو شغال'});
          const id=crypto.randomUUID();jobs[id]={user:me,status:'بدأ',episodes:[],errors:[],done:false};
          run(id,{chars:d.chars,story:d.story,lang:d.lang==='en'?'en':'ar',episodes:ep,minutes:mn,user:me});
          return json(200,{id});
        }
        json(404,{error:'غير موجود'});
      }catch{json(400,{error:'طلب غير صالح'})}
    });return;
  }
  const ext=path.extname(url);
  if(url.startsWith('/videos/')&&!me&&!req.headers.cookie){}
  if(!url.startsWith('/videos/')&&!['','.html','.png','.jpg','.json'].includes(ext)){res.writeHead(404);return res.end()}
  const f=path.join(url.startsWith('/videos/')?OUT:__dirname,path.basename(url==='/'?'index.html':url));
  fs.readFile(f,(e,data)=>{if(e){res.writeHead(404);return res.end()}res.writeHead(200,{'Content-Type':TYPES[path.extname(f)]||'application/octet-stream'});res.end(data)});
}).listen(process.env.PORT||3000,()=>console.log('CINEX AI: http://localhost:'+(process.env.PORT||3000)));
