// Canonical strings are shared by browser dispatch, stored preferences and
// AppKit menu payloads. Mod always means Command in this macOS application.
const modifierOrder=['Mod','Control','Alt','Shift'];
const modifierNames=new Map([['mod','Mod'],['cmd','Mod'],['command','Mod'],['meta','Mod'],['⌘','Mod'],['ctrl','Control'],['control','Control'],['⌃','Control'],['alt','Alt'],['opt','Alt'],['option','Alt'],['⌥','Alt'],['shift','Shift'],['⇧','Shift']]);
const namedKeys=new Map([['enter','Enter'],['return','Enter'],['↵','Enter'],['↩','Enter'],['space','Space'],['spacebar','Space'],['␣','Space'],['tab','Tab'],['⇥','Tab'],['backspace','Backspace'],['⌫','Backspace'],['delete','Delete'],['del','Delete'],['⌦','Delete'],['escape','Escape'],['esc','Escape'],['⎋','Escape'],['arrowleft','ArrowLeft'],['left','ArrowLeft'],['←','ArrowLeft'],['arrowright','ArrowRight'],['right','ArrowRight'],['→','ArrowRight'],['arrowup','ArrowUp'],['up','ArrowUp'],['↑','ArrowUp'],['arrowdown','ArrowDown'],['down','ArrowDown'],['↓','ArrowDown'],['home','Home'],['end','End'],['pageup','PageUp'],['pagedown','PageDown']]);
const shifted=Object.fromEntries(Array.from('!@#$%^&*()_+{}|:"<>?~').map((char,index)=>[char,Array.from('1234567890-=[]\\;\',./`')[index]]));
const printable=new Set(Array.from('abcdefghijklmnopqrstuvwxyz0123456789-=[]\\;\',./`'));
function parse(value,requireMod=true){
 if(typeof value!=='string'||value.length>100)return null;
 let text=value.normalize('NFKC').trim();if(!text)return null;
 // Symbols do not need separators. Human-entered modifier names accept +,
 // spaces or CodeMirror-style hyphens without losing a literal minus key.
 text=text.replace(/([⌘⌃⌥⇧])/g,'$1 ').replace(/\b(command|cmd|meta|mod|control|ctrl|option|opt|alt|shift)\s*[-+]?\s*/gi,'$1 ');
 const parts=text.trim().split(/\s+/),modifiers=new Set();let key;
 for(const part of parts){const modifier=modifierNames.get(part.toLowerCase());if(modifier){modifiers.add(modifier);continue;}if(key!==undefined)return null;key=part;}
 if(key===undefined)return null;
 if(Object.prototype.hasOwnProperty.call(shifted,key)){modifiers.add('Shift');key=shifted[key];}
 const lower=key.toLowerCase();key=namedKeys.get(lower)||(/^[a-z0-9]$/.test(lower)?lower:printable.has(key)?key:/^f(?:[1-9]|1\d|2[0-4])$/i.test(key)?key.toUpperCase():null);
 if(!key||requireMod&&!modifiers.has('Mod'))return null;
 return [...modifierOrder.filter(modifier=>modifiers.has(modifier)),key].join('-');
}
export function normalizeBinding(value){return parse(value);}
const codeKeys={Minus:'-',Equal:'=',BracketLeft:'[',BracketRight:']',Backslash:'\\',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/',Backquote:'`',Space:'Space',NumpadEnter:'Enter',NumpadAdd:'=',NumpadSubtract:'-',NumpadDecimal:'.'};
function keyFromCode(code){if(/^Key[A-Z]$/.test(code||''))return code.slice(3).toLowerCase();if(/^Digit[0-9]$/.test(code||''))return code.slice(5);return (Object.prototype.hasOwnProperty.call(codeKeys,code)?codeKeys[code]:null)||(/^Arrow(?:Left|Right|Up|Down)$|^(?:Enter|Backspace|Delete|Tab|Escape|Home|End|PageUp|PageDown|F(?:[1-9]|1\d|2[0-4]))$/.test(code||'')?code:null);}
export function bindingFromEvent(event){
 if(!event||event.isComposing||event.keyCode===229||(typeof event.getModifierState==='function'&&event.getModifierState('AltGraph'))||!event.metaKey)return null;
 let key=event.key,base=keyFromCode(event.code);
 if(['Meta','OS','Control','Alt','Shift','AltGraph','CapsLock','Fn'].includes(key))return null;
 // Option can generate accents/dead keys; shifted punctuation differs between
 // DOM key and physical code. Neither should silently change the recorded key.
 if(base&&(event.altKey||key==='Dead'||key==='Unidentified'||Object.prototype.hasOwnProperty.call(shifted,key)))key=base;
 if(key==='Dead'||key==='Unidentified'||key===undefined)return null;
 if(key===' ')key='Space';
 return normalizeBinding(['Mod',...(event.ctrlKey?['Control']:[]),...(event.altKey?['Alt']:[]),...(event.shiftKey?['Shift']:[]),key].join('-'));
}
export function formatBinding(value){
 const binding=normalizeBinding(value);if(!binding)return '';
 const parts=binding.split('-'),key=parts.pop();
 // The separator before a literal minus produces a trailing empty segment.
 const actual=key===''?'-':key;
 const labels={Mod:'⌘',Control:'⌃',Alt:'⌥',Shift:'⇧',Enter:'↵',Space:'空格',Tab:'⇥',Backspace:'⌫',Delete:'⌦',Escape:'Esc',ArrowLeft:'←',ArrowRight:'→',ArrowUp:'↑',ArrowDown:'↓',PageUp:'PgUp',PageDown:'PgDn'};
 return parts.map(part=>labels[part]||'').join('')+(labels[actual]||actual.toUpperCase());
}
const defaults={pasteMatchingStyle:'Mod-Alt-Shift-v',quickOpen:'Mod-Control-o',export:'Mod-p',open:'Mod-o',new:'Mod-n',openFolder:'Mod-Shift-o',save:'Mod-s',saveAs:'Mod-Shift-s',find:'Mod-f',workspaceSearch:'Mod-Shift-f',source:'Mod-/',sidebar:'Mod-Shift-b',focus:'Mod-Alt-Shift-f',reading:'Mod-Shift-r',preferences:'Mod-,',openLink:'Mod-Alt-Enter',back:'Mod-Alt-ArrowLeft',forward:'Mod-Alt-ArrowRight',goTo:'Mod-l',previousTab:'Mod-Shift-[',nextTab:'Mod-Shift-]',reopen:'Mod-Shift-t',closeTab:'Mod-w',undo:'Mod-z',redo:'Mod-Shift-z',imageImport:'Mod-Alt-i',toggleTask:'Mod-Enter',exportPDF:'Mod-Shift-e',exportHTML:'Mod-Alt-Shift-e',help:'Mod-Shift-/',commands:'Mod-Shift-p'};
const permanentAliases={source:['Mod-Shift-m'],workspaceSearch:['Mod-Alt-f'],zoomIn:['Mod-Shift-=']};
const zoomKeys=new Set(['Mod-=','Mod-Shift-=','Mod--','Mod-0']);
const locked=new Set(['pasteMatchingStyle','workspaceSearch','undo','redo','zoomIn','zoomOut','zoomReset']);
export function createKeybindingDefinitions(catalog){
 const seen=new Set();return (Array.isArray(catalog)?catalog:[]).filter(command=>command&&typeof command.id==='string'&&!seen.has(command.id)&&seen.add(command.id)).map(command=>{
  const fromLabel=String(command.shortcut||'').split(' · ')[0];
  const defaultBinding=normalizeBinding((Object.prototype.hasOwnProperty.call(defaults,command.id)?defaults[command.id]:null)||command.defaultBinding||fromLabel);
  return {id:command.id,title:String(command.title||command.id),group:String(command.group||'其他'),defaultBinding,aliases:[...(Object.prototype.hasOwnProperty.call(permanentAliases,command.id)?permanentAliases[command.id]:[])],locked:locked.has(command.id),...(locked.has(command.id)?{lockReason:command.id==='pasteMatchingStyle'?'保留 macOS 粘贴并匹配样式快捷键':command.id==='workspaceSearch'?'⌘⇧F 固定用于全局查找':command.id.startsWith('zoom')?'保留标准界面缩放快捷键':'保留标准撤销/重做，保护正文与输入框'}:{})};
 });
}
const reserved=new Map();
function reserve(bindings,title,kind='system',owner){for(const value of bindings){const binding=parse(value,false);if(binding)reserved.set(binding,{id:owner||'reserved:'+binding,title,binding,kind});}}
reserve(['Mod-a','Mod-c','Mod-x','Mod-v','Mod-Shift-v'],'系统文本编辑');
reserve(['Mod-Alt-Shift-v'],'粘贴并匹配样式','system','pasteMatchingStyle');
reserve(['Mod-z'],'撤销','system','undo');reserve(['Mod-Shift-z'],'重做','system','redo');
reserve(['Mod-q','Mod-Shift-q','Mod-Alt-Shift-q','Mod-h','Mod-Alt-h','Mod-m','Mod-Alt-m','Mod-Alt-w','Mod-Tab','Mod-Shift-Tab','Mod-`','Mod-Shift-`','Mod-Alt-Escape','Mod-Control-q','Mod-Control-f','Mod-Shift-3','Mod-Shift-4','Mod-Shift-5','Mod-Shift-6','Mod-Alt-d'],'macOS 系统操作');
reserve(['Mod-F5','Mod-Alt-F5','Mod-Alt-8','Mod-Alt-=','Mod-Alt-Shift-=','Mod-Alt--','Mod-Control-Alt-8','Mod-Control-Alt-,','Mod-Control-Alt-.'],'辅助功能','system');
reserve(['Control-Space','Control-Shift-Space','Mod-Space','Mod-Shift-Space','Mod-Alt-Space','Mod-Control-Space','Mod-Alt-Shift-Space','Mod-Control-Shift-Space','Mod-Control-Alt-Space','Mod-Control-Alt-Shift-Space'],'输入法切换或系统搜索');
reserve(['Mod-Control-d'],'词语定义','editor');
reserve(['Mod-g','Mod-Shift-g'],'查找下一处/上一处','editor');
reserve(['Mod-d','Mod-Shift-l'],'匹配项多选','editor');
reserve(['Mod-u','Mod-Shift-u'],'选区撤销/重做','editor');
reserve(['Mod-[','Mod-]','Mod-Alt-\\'],'缩进编辑','editor');
reserve(['Mod-Alt-[','Mod-Alt-]','Control-Alt-[','Control-Alt-]'],'折叠/展开代码','editor');
reserve(['Mod-Alt-g'],'行号跳转','editor');
reserve(['Mod-Shift-\\'],'匹配括号','editor');
reserve(['Mod-Alt-ArrowUp','Mod-Alt-ArrowDown'],'多光标编辑','editor');
reserve(['Mod-Alt-f'],'全局查找兼容快捷键','compatibility','workspaceSearch');reserve(['Mod-Shift-m'],'源码模式兼容快捷键','compatibility','source');
reserve(['Mod-Shift-f'],'全局查找','command','workspaceSearch');
function reservation(binding){
 if(reserved.has(binding))return reserved.get(binding);
 const key=binding.split('-').at(-1);
 if(['Backspace','Delete','Home','End','PageUp','PageDown'].includes(key)||/^Mod-(?:(?:Control|Shift)-)*Arrow(?:Left|Right|Up|Down)$/.test(binding))return {id:'reserved:'+binding,title:'系统文本导航或删除',binding,kind:'editor'};
 if(key==='Tab'||key==='Escape'||key==='Space')return {id:'reserved:'+binding,title:key==='Space'?'输入法切换或系统搜索':'系统窗口与取消操作',binding,kind:'system'};
 return null;
}
export const SPECIAL_KEYS=['Enter','Space','Tab','Backspace','Delete','Escape','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown',...Array.from({length:24},(_,index)=>'F'+(index+1))];
const reservedFamilyKeys=['Backspace','Delete','Home','End','PageUp','PageDown','Tab','Escape','Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'];
const reservedFamilies=[];
for(let bits=0;bits<8;bits++)for(const key of reservedFamilyKeys){const binding=['Mod',...(bits&1?['Control']:[]),...(bits&2?['Alt']:[]),...(bits&4?['Shift']:[]),key].join('-');if(reservation(binding))reservedFamilies.push(binding);}
export const RESERVED_BINDINGS=[...new Set([...reserved.keys(),...reservedFamilies])].filter(binding=>normalizeBinding(binding)===binding).sort();
export const reservedBindings=RESERVED_BINDINGS;
function safeDefinitionList(definitions){return Array.isArray(definitions)?definitions:[];}
function normalizedValue(value){if(value===null||typeof value==='string'&&!value.trim())return null;return normalizeBinding(value);}
function isDisabled(value){return value===null||typeof value==='string'&&!value.trim();}
function errorForReservation(binding,commandID){const claim=reservation(binding);return claim&&claim.id!==commandID?claim:null;}
function candidateOverrides(overrides,definitions){
 const result=Object.create(null);if(!overrides||typeof overrides!=='object'||Array.isArray(overrides))return result;
 for(const definition of definitions){if(!Object.prototype.hasOwnProperty.call(overrides,definition.id))continue;const value=overrides[definition.id];if(definition.locked)continue;const binding=normalizedValue(value);if(binding===null&&!isDisabled(value))continue;if(binding&&errorForReservation(binding,definition.id))continue;if(binding!==definition.defaultBinding)result[definition.id]=binding;}
 return result;
}
function claimsFor(overrides,definitions){
 const claims=new Map();for(const definition of definitions){const primary=Object.prototype.hasOwnProperty.call(overrides,definition.id)?overrides[definition.id]:definition.defaultBinding;for(const binding of new Set([primary,...(definition.aliases||[])].filter(Boolean))){const claimsAt=claims.get(binding)||[];claimsAt.push({id:definition.id,title:definition.title,binding,kind:binding===primary?'command':'compatibility'});claims.set(binding,claimsAt);}}return claims;
}
export function sanitizeKeybindings(overrides,definitions){
 definitions=safeDefinitionList(definitions);const result=candidateOverrides(overrides,definitions);
 // Drop every conflicting override together, then repeat: falling back to a
 // default can expose another collision. Input order never selects a winner.
 while(true){const invalid=new Set();for(const claims of claimsFor(result,definitions).values())if(claims.length>1)for(const claim of claims)if(Object.prototype.hasOwnProperty.call(result,claim.id))invalid.add(claim.id);if(!invalid.size)break;for(const id of invalid)delete result[id];}
 return Object.fromEntries(Object.entries(result));
}
export function resolveKeybindings(overrides,definitions){
 definitions=safeDefinitionList(definitions);const safe=sanitizeKeybindings(overrides,definitions);return definitions.map(definition=>{const binding=Object.prototype.hasOwnProperty.call(safe,definition.id)?safe[definition.id]:definition.defaultBinding;return {...definition,aliases:[...(definition.aliases||[])],binding,effectiveBindings:[...new Set([binding,...(definition.aliases||[])].filter(Boolean))],customized:Object.prototype.hasOwnProperty.call(safe,definition.id)};});
}
export function validateKeybinding(id,value,overrides,definitions){
 definitions=safeDefinitionList(definitions);const definition=definitions.find(item=>item.id===id);if(!definition)return {ok:false,error:'没有找到这个操作。'};
 const binding=normalizedValue(value);
 if(binding===null&&!isDisabled(value))return {ok:false,error:'请使用包含 ⌘ 的单个组合键；不支持普通文字、单独修饰键或输入法候选键。'};
 if(definition.locked&&binding!==definition.defaultBinding)return {ok:false,binding,error:definition.lockReason||'这个快捷键固定保留。'};
 if(binding){const claim=errorForReservation(binding,id);if(claim)return {ok:false,binding,error:`此组合键保留给「${claim.title}」，请换一个快捷键。`,conflict:claim};}
 const safe=sanitizeKeybindings(overrides,definitions);
 if(binding){for(const [claimed,claims] of claimsFor(safe,definitions)){if(claimed!==binding)continue;const conflict=claims.find(claim=>claim.id!==id);if(conflict)return {ok:false,binding,error:`与「${conflict.title}」冲突，请先更改或清除该操作的快捷键。`,conflict};}}
 return {ok:true,binding};
}

// Preserve unrelated overrides when upgrading the former quick-open Cmd-P default.
export function migrateLegacyKeybindings(value,version=0){
 const next=value&&typeof value==='object'&&!Array.isArray(value)?{...value}:{};
 if(version<2){
  for(const [id,key] of Object.entries(next))if(id!=='export'&&key==='Mod-p')delete next[id];
  if(!Object.hasOwn(next,'quickOpen')&&Object.entries(next).some(([id,key])=>id!=='quickOpen'&&key==='Mod-Control-o'))next.quickOpen=null;
 }
 for(const [id,key] of Object.entries(next))if(zoomKeys.has(key))delete next[id];
 return next;
}
