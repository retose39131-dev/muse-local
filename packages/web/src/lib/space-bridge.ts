const PREVIEW_STYLE_TAG =
  "<style data-muse-preview-lock>html,body{overflow:hidden!important;scrollbar-width:none!important;margin:0!important;}html::-webkit-scrollbar,body::-webkit-scrollbar,::-webkit-scrollbar{display:none!important;width:0!important;height:0!important;}</style>";

const HEAD_OPEN_RE = /<head(\s[^>]*)?>/i;
const HTML_OPEN_RE = /<html(\s[^>]*)?>/i;

function injectIntoHead(html: string, snippet: string): string {
  if (!html) return snippet;
  // Always pass a replacer callback so `$'` / `$&` / `$1` sequences inside
  // serialized user state are never interpreted as String.replace tokens.
  if (HEAD_OPEN_RE.test(html)) {
    return html.replace(HEAD_OPEN_RE, (_match, attrs = "") => `<head${attrs}>${snippet}`);
  }
  if (HTML_OPEN_RE.test(html)) {
    return html.replace(
      HTML_OPEN_RE,
      (_match, attrs = "") => `<html${attrs}><head>${snippet}</head>`,
    );
  }
  return `<!doctype html><html><head>${snippet}</head><body>${html}</body></html>`;
}

/**
 * Strips native scrollbars inside scaled Space cover cards so thumbnails look
 * like crisp full-viewport posters instead of clipped panes with white tracks.
 */
export function injectSpacePreviewStyles(html: string | null): string {
  if (!html) return "";
  return injectIntoHead(html, PREVIEW_STYLE_TAG);
}

function escapeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Injects the Muse Space persistence runtime into a sandboxed Space HTML
 * document:
 * - Exposes `window.museSpace = { id, getState(), setState(s), patchState(p) }`
 * - Parses initial state via `JSON.parse` to prevent `__proto__` literal mutation
 * - Restores controls after page scripts initialize (`load` + microtask/timer)
 * - Immediately flushes discrete `change` events (checkbox/radio/select) and
 *   debounces `input` typing so quick modal closes never lose user progress
 */
export function injectSpaceRuntimeBridge(
  html: string,
  spaceId: string,
  initialState: Record<string, unknown>,
): string {
  const safeId = escapeInlineJson(spaceId);
  const safeStateJsonString = escapeInlineJson(JSON.stringify(initialState ?? {}));
  const script = `<script data-muse-space-bridge>(function(){
  var SPACE_ID=${safeId};
  var hasOwn=Object.prototype.hasOwnProperty;
  var state={};
  try{
    var parsed=JSON.parse(${safeStateJsonString});
    if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))state=parsed;
  }catch(_){state={};}
  function emit(){try{window.parent.postMessage({type:"muse:space-state",spaceId:SPACE_ID,state:state},"*");}catch(_){}}
  window.museSpace={
    id:SPACE_ID,
    getState:function(){return state;},
    setState:function(next){
      if(next&&typeof next==="object"&&!Array.isArray(next)){
        var preserved=hasOwn.call(state,"__controls")&&!hasOwn.call(next,"__controls")?{__controls:state.__controls}:{};
        state=Object.assign({},preserved,next);
        emit();
      }
      return state;
    },
    patchState:function(patch){
      if(patch&&typeof patch==="object"&&!Array.isArray(patch)){
        state=Object.assign({},state,patch);
        emit();
      }
      return state;
    }
  };
  function controlKey(el,idx){
    if(el.id)return "id:"+el.id;
    var name=el.getAttribute("name");
    if(name){return el.type==="radio"?"radio:"+name+":"+el.value:"name:"+name+":"+idx;}
    return "idx:"+el.tagName.toLowerCase()+":"+(el.type||"")+":"+idx;
  }
  function controls(){return Array.prototype.slice.call(document.querySelectorAll("input,textarea,select"));}
  function captureControls(){
    var map={};
    controls().forEach(function(el,idx){
      if(el.type==="password"||el.type==="file"||el.type==="button"||el.type==="submit"||el.type==="reset")return;
      var k=controlKey(el,idx);
      if(el.type==="checkbox"||el.type==="radio"){map[k]=Boolean(el.checked);}
      else{map[k]=el.value;}
    });
    state=Object.assign({},state,{__controls:map});
    emit();
  }
  var restoring=false;
  function restoreControls(){
    var map=hasOwn.call(state,"__controls")&&state.__controls&&typeof state.__controls==="object"?state.__controls:null;
    if(!map)return;
    restoring=true;
    try{
      controls().forEach(function(el,idx){
        var k=controlKey(el,idx);
        if(!hasOwn.call(map,k))return;
        var val=map[k];
        if(el.type==="checkbox"||el.type==="radio"){
          var next=Boolean(val);
          if(el.checked!==next){el.checked=next;el.dispatchEvent(new Event("change",{bubbles:true}));}
        }else if(typeof val==="string"&&el.value!==val){
          el.value=val;
          el.dispatchEvent(new Event("input",{bubbles:true}));
          el.dispatchEvent(new Event("change",{bubbles:true}));
        }
      });
    }finally{restoring=false;}
  }
  function init(){
    var timer=null;
    function scheduleDebounced(){clearTimeout(timer);timer=setTimeout(captureControls,220);}
    document.addEventListener("change",function(){if(restoring)return;clearTimeout(timer);captureControls();},true);
    document.addEventListener("input",function(){if(restoring)return;scheduleDebounced();},true);
    window.addEventListener("pagehide",function(){if(timer){clearTimeout(timer);captureControls();}});
    // Defer restore until after page scripts attach their own DOMContentLoaded/load listeners.
    setTimeout(restoreControls,0);
    window.addEventListener("load",function(){setTimeout(restoreControls,0);},{once:true});
  }
  if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",init);}else{init();}
})();</script>`;
  return injectIntoHead(html, script);
}
