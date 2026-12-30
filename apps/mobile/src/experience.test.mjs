import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
const read = p => readFileSync(new URL(p,import.meta.url),"utf8");
const home = read("../app/(tabs)/(studio)/index.tsx");
const result = read("./studio/result-view.tsx");
const controls = read("./studio/controls.tsx");
function extract(src,a,b) {
  const from=src.indexOf(a), to=src.indexOf(b,from+a.length);
  assert.ok(from>=0&&to>from,a); return src.slice(from,to);
}
function run(code,scope) {
  return runInNewContext(ts.transpile(code,{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}),scope);
}
const render = {React:{createElement:(type,props,...children)=>({type,props:props??{},children}),Fragment:"Fragment"},
 View:"View",Text:"Text",Pressable:"Pressable",Image:"Image",Icon:"Icon",Button:"Button",Notice:"Notice",useT:()=>((_tr,en)=>en),
 styles:new Proxy({}, {get:(_,key)=>key}),Space:{s:8,m:12,l:16},Theme:{text:"#141210",accent:"#FF7A00"},Press:{media:"media"}};
const flatten=node=>!node||typeof node!=="object"?[]:Array.isArray(node)?node.flatMap(flatten):[node,...(node.children??[]).flatMap(flatten)];
test("Every readable draft remains recoverable, even if it matches example dimensions and text",()=>{
  const candidates=[{id:"real",headline:"Sample",price:"1",cutout:{width:512,height:512}},{id:"older",headline:"Older"}];
  const fn=run(extract(home,"function readWorkspaceDrafts(","\n/** The frame shape")+"\nreadWorkspaceDrafts;",{listDrafts:()=>candidates});
  assert.deepEqual(fn(),candidates);
});
test("Workspace JSX shows every saved draft when expanded and routes exact selected id",()=>{
  const drafts=Array.from({length:5},(_,i)=>({id:String(i),headline:"Item "+i,price:String(890+i),thumbnail:"file://"+i,sourceClip:null,ratio:"9:16"}));
  let opened;
  const jsx=run(extract(home,"function StudioWorkspace(","\n/** Name and one detail")+"\nStudioWorkspace(props);",{
    ...render,props:{drafts,expanded:true,onToggle(){},onOpen:d=>{opened=d;},onRefresh(){},failure:false,refreshing:false},
    draftTitle:(d,f)=>d.headline||f,
  });
  const nodes=flatten(jsx);
  assert.equal(nodes.filter(n=>n.props?.testID?.startsWith("workspace-draft-")).length,5);
  nodes.find(n=>n.props?.testID==="workspace-draft-4").props.onPress();
  assert.equal(opened.id,"4");
  assert.ok(nodes.some(n=>n.type==="Text" && n.children.join("").includes("894") && n.children.join("").includes("9:16")));
  assert.ok(nodes.filter(n=>n.type==="Image").every(n=>n.props.resizeMode==="contain"));
});
test("Workspace failure has a working retry, not a false empty-state claim",()=>{
  let retried=0;
  const jsx=run(extract(home,"function StudioWorkspace(","\n/** Name and one detail")+"\nStudioWorkspace(props);",{
    ...render,props:{drafts:[],expanded:false,onToggle(){},onOpen(){},onRefresh(){retried++;},failure:true,refreshing:false},
  });
  const notice=flatten(jsx).find(n=>n.type==="Notice");
  assert.ok(notice); notice.props.action.onPress(); assert.equal(retried,1);
});
test("Editor tab controls distribute equally and wrap on small or large text screens",()=>{
  const fn=extract(controls,"export function EditorTabs<","\n/**\n * Vitrin editor bottom sheet").replace("export function","function");
  let selected;
  const props={tabs:[{id:"look",label:"Look",testID:"look"},{id:"text",label:"Text",testID:"text"}],active:"look",onChange:v=>selected=v};
  const jsx=run(fn+"\nEditorTabs(props);",{...render,props,useWindowDimensions:()=>({width:320,fontScale:1.8}),tap(){},CHROME_SCALE:1.3,Press:{filled:"filled"}});
  const nodes=flatten(jsx);
  assert.ok(nodes[0].props.style.includes("pillRowCompact"));
  const item=nodes.find(n=>n.props?.testID==="text");
  assert.ok(item.props.style({pressed:false}).includes("pillCompact"));
  item.props.onPress(); assert.equal(selected,"text");
});
test("Result contains a visible format and duration summary independent of playback",()=>{
  assert.match(result,/testID="result-export-summary"/);
  assert.match(result,/exportRatioLabel\(aspect\)/);
});
test("Template gallery goal filter routes only the selected shelf and keeps an All choice",()=>{
  const gallery=read("./studio/template-gallery.tsx");
  const fn=extract(gallery,"export const TemplateGallery = memo(function TemplateGallery(","\n/** Height of the editor").replace("export const TemplateGallery","const TemplateGallery");
  let next;
  const renderGallery=goal=>run(fn+"\nTemplateGallery(props);",{...render,memo:f=>f,useEffect(){},useState:()=>[goal,v=>next=v],pruneGalleryPosters(){},
    props:{armed:true,bottomInset:0,loops:true,onPick(){},onEditorial(){},onCover(){},onSeason(){},onSeasonSample(){}},
    ScrollView:"ScrollView",EditorialShelf:"EditorialShelf",SeasonShelf:"SeasonShelf",Shelf:"Shelf",
    EDITORIAL_NAME:{tr:"Editoryal",en:"Editorial"},galleryShelves:()=>[{id:"new",tr:"Yeni",en:"New",cards:[]},{id:"sale",tr:"İndirim",en:"Sale",cards:[{}]}],hasSubjectMask:()=>true});
  const nodes=flatten(renderGallery("sale"));
  assert.equal(nodes.filter(n=>n.type==="Shelf").length,1);
  assert.equal(nodes.find(n=>n.type==="Shelf").props.title,"Sale");
  assert.ok(!nodes.some(n=>n.type==="EditorialShelf"||n.type==="SeasonShelf"));
  nodes.find(n=>n.props?.testID==="gallery-filter-all").props.onPress();
  assert.equal(next,"all");
  const all=flatten(renderGallery("all")).filter(n=>["EditorialShelf","SeasonShelf","Shelf"].includes(n.type));
  assert.deepEqual(all.map(n=>n.type),["EditorialShelf","SeasonShelf","Shelf","Shelf"]);
});

test("Reselecting an open Metin tab leaves editing fields open; collapsed tabs reopen",()=>{
  const fn=extract(controls,"export function EditorTabs<","\n/**\n * Vitrin editor bottom sheet").replace("export function","function");
  let opened=0;
  const renderTabs=collapsed=>run(fn+"\nEditorTabs(props);",{
    ...render,props:{tabs:[{id:"text",label:"Text",testID:"text"}],active:"text",onChange(){},onActiveTap(){opened++;},collapsed},
    useWindowDimensions:()=>({width:320,fontScale:1.8}),tap(){},CHROME_SCALE:1.3,Press:{filled:"filled"},
  });
  const open=flatten(renderTabs(false)).find(n=>n.props?.testID==="text");
  assert.equal(open.props.accessibilityHint,undefined);
  open.props.onPress();
  assert.equal(opened,0,"A selected tool must not collapse the controls");
  const shut=flatten(renderTabs(true)).find(n=>n.props?.testID==="text");
  assert.equal(shut.props.accessibilityState.expanded,false);
  assert.equal(shut.props.accessibilityHint,"Opens the panel");
  shut.props.onPress();
  assert.equal(opened,1);
});
test("Home reserves tab-bar space in its actual scroll viewport, not only trailing content",()=>{
  const layout=read("../app/(tabs)/_layout.tsx");
  assert.match(layout,/name="\(studio\)"[\s\S]{0,150}disableAutomaticContentInsets/);
  assert.match(home,/style=\{\[styles\.scroll, \{ paddingBottom: tabInset \}\]\}/);
  assert.match(home,/testID="home-scroll"/);
  assert.doesNotMatch(home,/<ClassicShelf\s+bottomInset=\{tabInset\}/);
  assert.doesNotMatch(home,/styles\.pickError, \{ paddingBottom: tabInset/);
});
test("Text fields precede optional campaign shortcuts instead of pushing inputs below the fold",()=>{
  const panels=read("./studio/panels.tsx");
  const body=extract(panels,"function TextFields(","/** \"Mixkit Summer.m4a\"");
  assert.ok(body.indexOf('{on("name") && cell(name')<body.indexOf("{!stacked && !!extras"));
  assert.ok(body.indexOf('{on("price") && cell(priceField')<body.indexOf("{!stacked && !!extras"));
});

test("Dedicated preview resize button describes its effect to VoiceOver",()=>{
  const player=read("./studio/preview-player.tsx").replace(/\r\n/g,"\n");
  const fn=extract(player,"export function TransportButton(","\n/**\n * The ready transport row").replace("export function","function");
  const jsx=run(fn+"\nTransportButton(props);",{...render,props:{icon:"preview",label:"Enlarge preview",hint:"Closes the panel",onPress(){}},styles:new Proxy({}, {get:(_,key)=>key})});
  assert.equal(jsx.props.accessibilityLabel,"Enlarge preview");
  assert.equal(jsx.props.accessibilityHint,"Closes the panel");
  const editor=read("../app/create.tsx");
  assert.match(editor,/hint=\{sheetShut\s*\? t\("Paneli açar", "Opens the panel"\)\s*: t\("Paneli kapatır", "Closes the panel"\)\}/);
});
