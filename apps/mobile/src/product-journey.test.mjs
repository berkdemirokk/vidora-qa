// Regression contracts executed against the actual Home callback and ResultView JSX.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
const read = file => readFileSync(new URL(file, import.meta.url),'utf8');
const home = read('../app/(tabs)/(studio)/index.tsx');
const result = read('./studio/result-view.tsx');
const transpile = src => ts.transpile(src,{target:ts.ScriptTarget.ES2022, jsx:ts.JsxEmit.React});
const take = (src,start,end) => {
  const a=src.indexOf(start), b=src.indexOf(end,a+start.length);
  assert.ok(a>=0 && b>a); return src.slice(a,b);
};
test('photo picker failure keeps the exact editorial cut and season for retry', async () => {
  const callback=take(home,'const pickEditorial = useCallback','\n  // A gallery card');
  let calls=0, error=false, cut='ritim', sheet=null;
  const opened=[]; const retryPick={current:null};
  const scope={useCallback:f=>f, picking:{current:false}, retryPick,
    pickProductPhotos:async()=>{if(++calls===1)throw Error('photo unreadable');return ['file:///photo.jpg'];},
    setPickError:v=>{error=v;}, setSheetVariant(){}, setSheetCut:v=>{sheet=v;}, setChooser(){},
    cutMinPhotos:()=>1, cutById:v=>v, photosMissing:(min,count)=>Math.max(0,min-count),
    routerNow:{current:{}}, openEditor:(_router,input)=>opened.push(JSON.parse(JSON.stringify(input))), setMissing(){}, diag(){}};
  const fn=runInNewContext(transpile(callback+'\npickEditorial;'),scope);
  assert.equal(await fn(cut,'spring'),false);
  assert.equal(error,true);
  assert.equal(sheet,null);
  assert.equal(typeof retryPick.current,'function','failed picker must offer retry of original route');
  await retryPick.current();
  assert.equal(error,false);
  assert.deepEqual(opened,[{start:{editorial:'1',cut:'ritim',season:'spring'},photos:['file:///photo.jpg']}]);
});

function renderResult({width=390,fontScale=1,busy=false,note}={}) {
  const code=transpile(take(result,'export function ResultView(','\n/** Rounded top corners')
    .replace('export function ResultView','function ResultView')+'\nResultView(props);');
  const callback=()=>{};
  const nodes=runInNewContext(code,{
    props:{uri:'file:///result.mp4',busy,note,onSave:callback,onShare:callback,onDone:callback,onEdit:callback,listing:{}},
    SINGLE_FLOW:true, useT:()=>((_tr,en)=>en), useSafeAreaInsets:()=>({top:44,bottom:20}), useWindowDimensions:()=>({width,height:568,fontScale}),
    useReduceMotion:()=>true,useUpper:()=>String, useState:initial=>[typeof initial==='function'?initial():initial,callback],
    useEffect(){},useRef:v=>({current:v}),useVideoPlayer:()=>({}),
    Animated:{Value:class{interpolate(){return 0;}},View:'AnimatedView'},
    listingAvailability:async()=>null,hasListing:()=>false,clockLabel:()=> '0:10',
    CaptionSheet:'CaptionSheet',ListingSheet:'ListingSheet',Pressable:'Pressable',Text:'Text',View:'View',Button:'Button',VideoView:'VideoView',Icon:'Icon',ActivityIndicator:'ActivityIndicator',
    ScrollView:'ScrollView', StyleSheet:{absoluteFill:{}}, CHROME_SCALE:1.3,MaxScale:{chrome:1.3},
    Space:{xs:4,s:8,m:12,l:16,xl:24},Theme:{raised:'white',onMedia:'white'},Press:{text:{}},
    styles:new Proxy({}, {get:(_o,key)=>key}),
    React:{createElement:(type,props,...children)=>({type,props:props??{},children}), Fragment:'Fragment'},
  });
  const all=[]; const visit=n=>{if(!n||typeof n!=='object')return; if(Array.isArray(n)){n.forEach(visit);return;} all.push(n); n.children?.forEach(visit);}; visit(nodes);
  return all;
}
test('result offers direct share without forcing a Photos save', () => {
  const nodes=renderResult();
  const status=nodes.find(n=>n.props?.testID==='result-status');
  assert.match(status.children.join(' '), /share directly/i);
  assert.doesNotMatch(status.children.join(' '), /Save to Photos to share/);
  assert.equal(nodes.find(n=>n.props?.testID==='share').props.disabled,false);
});
test('result navigation and tool controls are disabled while save or share is active',()=>{
  const nodes=renderResult({busy:true});
  for(const id of ['result-edit','result-bar-done','caption-open','share']){
    const control=nodes.find(n=>n.props?.testID===id);
    assert.equal(control.props.disabled,true,id);
  }
});
test('small or large-text result uses full-width safe navigation and stacked actions',()=>{
  const compact=renderResult({width:320,fontScale:1.8});
  const standard=renderResult();
  const actions=compact.find(n=>n.props?.testID==='result-actions');
  assert.ok(actions,'result action row exists');
  assert.ok(actions.props.style.includes('stackRow'),'compact actions must stack');
  assert.equal(standard.find(n=>n.props?.testID==='result-actions').props.style.includes('stackRow'),false);
  const nav=compact.find(n=>n.props?.testID==='result-navigation');
  assert.equal(nav.props.style[1].left,16);
  assert.equal(nav.props.style[1].right,16);
  const scroller=compact.find(n=>n.props?.testID==='result-scroll');
  assert.equal(scroller?.type,'ScrollView');
  assert.ok(scroller.props.style.maxHeight > 160 && scroller.props.style.maxHeight <= 320);
  assert.equal(compact.filter(n=>n.props?.style==='chipText').length,0);
  assert.ok(nav.props.style[1].top>=44);
});

test('native back gesture does not close a result while saving or sharing',()=>{
  const create=read('../app/create.tsx');
  const callback=take(create,'  usePreventRemove(\n','\n  async function run(');
  let handler, closed=0;
  const busy={current:true};
  runInNewContext(transpile(callback),{
    usePreventRemove:(_blocked,onRemove)=>{handler=onRemove;}, leave:false,
    showResult:true, output:{id:'video'}, progress:null,exportAllLine:null,dirty:false,
    running:busy, rendering:{current:false}, setShowResult:value=>{if(value===false)closed++;},
    leaveWithDraft:()=>{throw Error('should not leave the work');},
  });
  handler({repeat(){}});
  assert.equal(closed,0,'back swipe must keep the active save/share result');
  busy.current=false;
  handler({repeat(){}});
  assert.equal(closed,1,'normal back still returns to editing');
});
