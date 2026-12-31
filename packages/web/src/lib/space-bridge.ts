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
 * Injects the Muse Space persistence and live action runtime into a sandboxed
 * Space HTML document:
 * - Exposes `window.museSpace = { id, getState(), setState(s), patchState(p),
 *   invokeAction(name, input), onAction(cb), onStateChange(cb) }`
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
  var actionListeners=[];
  var pendingActions=[];
  var stateListeners=[];
  var seenInvocations=[];
  var dirtyControls={};
  var pending={};
  var reqSeq=0;
  function isObj(v){return Boolean(v&&typeof v==="object"&&!Array.isArray(v));}
  function markInvocationApplied(invocationId){
    if(typeof invocationId!=="string"||!invocationId)return false;
    var idx=seenInvocations.indexOf(invocationId);
    if(idx!==-1){
      seenInvocations.splice(idx,1);
      seenInvocations.push(invocationId);
      return true;
    }
    seenInvocations.push(invocationId);
    if(seenInvocations.length>64)seenInvocations.shift();
    return false;
  }
  try{
    var parsed=JSON.parse(${safeStateJsonString});
    if(isObj(parsed))state=parsed;
  }catch(_){state={};}
  function emit(){try{window.parent.postMessage({type:"muse:space-state",spaceId:SPACE_ID,state:state},"*");}catch(_){}}
  function notifyState(){
    var list=stateListeners.slice();
    for(var i=0;i<list.length;i++){try{list[i](state);}catch(_){}}
  }
  function notifyAction(payload){
    if(actionListeners.length===0){
      pendingActions.push(payload);
      if(pendingActions.length>32)pendingActions.shift();
      return;
    }
    var list=actionListeners.slice();
    for(var i=0;i<list.length;i++){try{list[i](payload);}catch(_){}}
  }
  function applyRemoteState(next){
    if(!isObj(next))return;
    state=Object.assign({},next);
    restoreControls();
    notifyState();
  }
  window.museSpace={
    id:SPACE_ID,
    getState:function(){return state;},
    setState:function(next){
      if(isObj(next)){
        var preserved=hasOwn.call(state,"__controls")&&!hasOwn.call(next,"__controls")?{__controls:state.__controls}:{};
        state=Object.assign({},preserved,next);
        emit();
        notifyState();
      }
      return state;
    },
    patchState:function(patch){
      if(isObj(patch)){
        state=Object.assign({},state,patch);
        emit();
        notifyState();
      }
      return state;
    },
    invokeAction:function(actionName,input){
      if(typeof actionName!=="string"||!actionName.trim()){
        return Promise.reject(new Error("Action name is required"));
      }
      var requestId="req_"+(++reqSeq)+"_"+Date.now();
      var payloadInput=isObj(input)?input:{};
      return new Promise(function(resolve,reject){
        var timer=setTimeout(function(){
          delete pending[requestId];
          reject(new Error("Space action timed out"));
        },15000);
        pending[requestId]={resolve:resolve,reject:reject,timer:timer};
        try{
          window.parent.postMessage({
            type:"muse:space-action-call",
            spaceId:SPACE_ID,
            requestId:requestId,
            action:actionName,
            input:payloadInput
          },"*");
        }catch(err){
          clearTimeout(timer);
          delete pending[requestId];
          reject(err);
        }
      });
    },
    onAction:function(listener){
      if(typeof listener!=="function")return function(){};
      actionListeners.push(listener);
      if(pendingActions.length>0){
        var queued=pendingActions.splice(0,pendingActions.length);
        for(var i=0;i<queued.length;i++){try{listener(queued[i]);}catch(_){}}
      }
      return function(){
        var idx=actionListeners.indexOf(listener);
        if(idx!==-1)actionListeners.splice(idx,1);
      };
    },
    onStateChange:function(listener){
      if(typeof listener!=="function")return function(){};
      stateListeners.push(listener);
      return function(){
        var idx=stateListeners.indexOf(listener);
        if(idx!==-1)stateListeners.splice(idx,1);
      };
    }
  };
  function controlKey(el,idx){
    if(el.id)return "id:"+el.id;
    var name=el.getAttribute("name");
    if(name){return el.type==="radio"?"radio:"+name+":"+el.value:"name:"+name+":"+idx;}
    return "idx:"+el.tagName.toLowerCase()+":"+(el.type||"")+":"+idx;
  }
  function controls(){return Array.prototype.slice.call(document.querySelectorAll("input,textarea,select"));}
  function isTextControl(el){
    if(!el||!el.tagName)return false;
    var tag=el.tagName;
    if(tag==="TEXTAREA")return true;
    if(tag!=="INPUT")return false;
    var t=(el.type||"text").toLowerCase();
    return t!=="checkbox"&&t!=="radio"&&t!=="button"&&t!=="submit"&&t!=="reset"&&t!=="file"&&t!=="hidden";
  }
  function setControlDirty(target,isDirty){
    if(!isTextControl(target))return;
    var list=controls();
    var idx=list.indexOf(target);
    if(idx===-1)return;
    var k=controlKey(target,idx);
    if(isDirty)dirtyControls[k]=true;
    else delete dirtyControls[k];
  }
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
    notifyState();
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
        if(el===document.activeElement&&isTextControl(el)&&dirtyControls[k])return;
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
  window.addEventListener("message",function(event){
    if(event.source!==window.parent)return;
    var data=event.data;
    if(!isObj(data)||data.spaceId!==SPACE_ID)return;
    if(data.type==="muse:space-action-result"){
      var requestId=typeof data.requestId==="string"?data.requestId:"";
      var entry=requestId&&hasOwn.call(pending,requestId)?pending[requestId]:null;
      if(!entry)return;
      clearTimeout(entry.timer);
      delete pending[requestId];
      var seenRes=markInvocationApplied(data.invocationId);
      var alreadyAppliedRes=data.skipStateApply===true||seenRes;
      if(!alreadyAppliedRes&&isObj(data.state))applyRemoteState(data.state);
      if(data.ok===true){
        entry.resolve({ok:true,result:data.result,state:data.state});
      }else{
        entry.reject(new Error(typeof data.error==="string"&&data.error?data.error:"Space action failed"));
      }
      return;
    }
    if(data.type==="muse:space-action"){
      var seenAct=markInvocationApplied(data.invocationId);
      var alreadyAppliedAct=data.skipStateApply===true||seenAct;
      if(!alreadyAppliedAct&&isObj(data.state))applyRemoteState(data.state);
      notifyAction({
        action:data.action,
        input:data.input,
        result:data.result,
        state:data.state,
        caller:data.caller,
        invocationId:data.invocationId,
        invokedAt:data.invokedAt
      });
      return;
    }
    if(data.type==="muse:space-state-sync"){
      if(isObj(data.state))applyRemoteState(data.state);
    }
  });
  try{window.parent.postMessage({type:"muse:space-ready",spaceId:SPACE_ID},"*");}catch(_){}
  function clearPendingActions(){
    var ids=Object.keys(pending);
    for(var i=0;i<ids.length;i++){
      clearTimeout(pending[ids[i]].timer);
      delete pending[ids[i]];
    }
  }
  function init(){
    var timer=null;
    function scheduleDebounced(){clearTimeout(timer);timer=setTimeout(captureControls,220);}
    document.addEventListener("change",function(){if(restoring)return;clearTimeout(timer);captureControls();},true);
    document.addEventListener("input",function(e){if(restoring)return;setControlDirty(e.target,true);scheduleDebounced();},true);
    document.addEventListener("blur",function(e){setControlDirty(e.target,false);},true);
    window.addEventListener("pagehide",function(){
      if(timer){clearTimeout(timer);captureControls();}
      clearPendingActions();
    });
    // Defer restore until after page scripts attach their own DOMContentLoaded/load listeners.
    setTimeout(restoreControls,0);
    window.addEventListener("load",function(){setTimeout(restoreControls,0);},{once:true});
  }
  if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",init);}else{init();}
})();</script>`;
  return injectIntoHead(html, script);
}

/**
 * Injects a minimal resize bridge into an inline Chat Widget HTML document
 * exposing `window.museWidget = { id, setHeight(px) }`. Keeps the iframe
 * strictly sandboxed (`sandbox="allow-scripts allow-forms"`, no same-origin).
 */
export function injectWidgetRuntimeBridge(
  html: string,
  widgetId: string,
): string {
  const safeId = escapeInlineJson(widgetId);
  const script = `<script data-muse-widget-bridge>(function(){
  var WIDGET_ID=${safeId};
  window.museWidget={
    id:WIDGET_ID,
    setHeight:function(px){
      var next=Number(px);
      if(!isFinite(next))return;
      try{
        window.parent.postMessage({
          type:"muse:widget-resize",
          widgetId:WIDGET_ID,
          height:Math.round(next)
        },"*");
      }catch(_){}
    }
  };
})();</script>`;
  return injectIntoHead(html, script);
}
