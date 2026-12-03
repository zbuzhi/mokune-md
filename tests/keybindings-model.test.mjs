import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {createCommandCatalog} from '../src/web/command-model.mjs';
import {migrateLegacyKeybindings,createKeybindingDefinitions,normalizeBinding,bindingFromEvent,formatBinding,validateKeybinding,sanitizeKeybindings,resolveKeybindings,RESERVED_BINDINGS,SPECIAL_KEYS} from '../src/web/keybindings-model.mjs';
const shortcuts=JSON.parse(readFileSync(new URL('../src/web/shortcuts.json',import.meta.url))),catalog=createCommandCatalog(shortcuts),definitions=createKeybindingDefinitions(catalog);
const byID=id=>definitions.find(definition=>definition.id===id);
test('keybinding definitions retain all commands, formatting defaults and compatibility aliases',()=>{
 assert.equal(definitions.length,catalog.length);assert.equal(new Set(definitions.map(definition=>definition.id)).size,catalog.length);
 for(const shortcut of shortcuts)assert.equal(byID('format.'+shortcut.action).defaultBinding,normalizeBinding(shortcut.binding));
 for(const [id,key] of Object.entries({find:'Mod-f',workspaceSearch:'Mod-Shift-f',commands:'Mod-Shift-p',help:'Mod-Shift-/',preferences:'Mod-,',focus:'Mod-Alt-Shift-f',toggleTask:'Mod-Enter',back:'Mod-Alt-ArrowLeft'}))assert.equal(byID(id).defaultBinding,key);
 assert.deepEqual(byID('source').aliases,['Mod-Shift-m']);assert.deepEqual(byID('workspaceSearch').aliases,['Mod-Alt-f']);
 for(const id of ['workspaceSearch','undo','redo'])assert.equal(byID(id).locked,true);
 assert.equal(byID('statistics').defaultBinding,null);
});
test('normalization accepts modifiers, symbols and punctuation without losing physical base keys',()=>{
 for(const value of ['⌘⇧F','Shift+Command+F','mod-shift-f','COMMAND SHIFT F'])assert.equal(normalizeBinding(value),'Mod-Shift-f',value);
 assert.equal(normalizeBinding('cmd ctrl alt shift K'),'Mod-Control-Alt-Shift-k');assert.equal(normalizeBinding('⌘?'),'Mod-Shift-/');assert.equal(normalizeBinding('Mod->'),'Mod-Shift-.');assert.equal(normalizeBinding('Mod-Shift-]'),'Mod-Shift-]');assert.equal(normalizeBinding('Mod--'),'Mod--');assert.equal(normalizeBinding('Mod-Alt-\\'),'Mod-Alt-\\');assert.equal(normalizeBinding('⌘⌥Enter'),'Mod-Alt-Enter');assert.equal(normalizeBinding('Mod-F12'),'Mod-F12');
 for(const value of ['',null,undefined,4,{},'k','Control-Space','Alt-e','Shift-A','Mod','Mod-Shift','Mod-a b','Mod-中','Mod-Dead','Mod-Shift-Unknown','Mod-CommandName','Mod-constructor','Mod-toString','Mod-__proto__', 'Mod-'+ 'x'.repeat(101)])assert.equal(normalizeBinding(value),null,String(value));
});
test('recorded events preserve Shift punctuation and Option dead keys but never consume IME input',()=>{
 assert.equal(bindingFromEvent({key:'>',code:'Period',metaKey:true,shiftKey:true}),'Mod-Shift-.');
 assert.equal(bindingFromEvent({key:'?',code:'Slash',metaKey:true,shiftKey:true}),'Mod-Shift-/');
 assert.equal(bindingFromEvent({key:'Dead',code:'KeyE',metaKey:true,altKey:true}),'Mod-Alt-e');
 assert.equal(bindingFromEvent({key:'∫',code:'KeyB',metaKey:true,altKey:true}),'Mod-Alt-b');
 assert.equal(bindingFromEvent({key:'ArrowLeft',metaKey:true,altKey:true}),'Mod-Alt-ArrowLeft');
 for(const event of [{key:'a',code:'KeyA',metaKey:true,isComposing:true},{key:'a',metaKey:true,keyCode:229},{key:'a',metaKey:true,getModifierState:name=>name==='AltGraph'},{key:' ',ctrlKey:true},{key:'Dead',metaKey:true},{key:'Meta',code:'MetaLeft',metaKey:true},{key:'z',altKey:true}])assert.equal(bindingFromEvent(event),null);
});
test('display labels stay readable and no-key values remain empty',()=>{
 assert.equal(formatBinding('Mod-Alt-Shift-e'),'⌘⌥⇧E');assert.equal(formatBinding('Mod-Control-k'),'⌘⌃K');assert.equal(formatBinding('Mod--'),'⌘-');assert.equal(formatBinding('Mod-Alt-ArrowLeft'),'⌘⌥←');assert.equal(formatBinding('Mod-Enter'),'⌘↵');assert.equal(formatBinding('Mod-Shift-/'),'⌘⇧/');assert.equal(formatBinding(null),'');assert.equal(formatBinding('bad'),'');
});
test('conflicts identify the existing command and never silently replace it',()=>{
 const conflict=validateKeybinding('format.bold','Mod-i',{},definitions);assert.equal(conflict.ok,false);assert.equal(conflict.conflict.id,'format.italic');assert.match(conflict.error,/斜体/);
 assert.equal(validateKeybinding('format.bold','Mod-Alt-y',{},definitions).ok,true);
 assert.equal(validateKeybinding('format.bold','Mod-b',{},definitions).ok,true);
 assert.equal(validateKeybinding('format.bold',null,{},definitions).ok,true);
 assert.equal(validateKeybinding('not-command','Mod-Alt-y',{},definitions).ok,false);
});
test('system editing, IME, search navigation and CodeMirror functions cannot be shadowed',()=>{
 for(const key of ['Mod-a','Mod-c','Mod-v','Mod-x','Mod-z','Mod-Shift-z','Mod-q','Mod-h','Mod-m','Mod-Alt-w','Mod-Control-d','Mod-Space','Mod-Control-Space','Mod-Tab','Mod-Backspace','Mod-Delete','Mod-Shift-ArrowLeft','Mod-ArrowDown','Mod-g','Mod-Shift-g','Mod-Alt-g','Mod-d','Mod-Shift-l','Mod-u','Mod-Shift-u','Mod-[','Mod-]','Mod-Alt-[','Mod-Alt-]','Mod-Alt-ArrowUp','Mod-Alt-ArrowDown','Mod-Alt-\\','Mod-Shift-\\']){
  const result=validateKeybinding('statistics',key,{},definitions);assert.equal(result.ok,false,key);assert.ok(result.error,key);assert.ok(RESERVED_BINDINGS.includes(normalizeBinding(key)),key);
 }
 assert.ok(SPECIAL_KEYS.includes('Enter'));assert.ok(SPECIAL_KEYS.includes('F24'));assert.equal(new Set(RESERVED_BINDINGS).size,RESERVED_BINDINGS.length);
});
test('locked defaults and permanent aliases remain available after customization or disable',()=>{
 for(const id of ['workspaceSearch','undo','redo']){assert.equal(validateKeybinding(id,byID(id).defaultBinding,{},definitions).ok,true);assert.equal(validateKeybinding(id,null,{},definitions).ok,false);assert.equal(validateKeybinding(id,'Mod-Alt-y',{},definitions).ok,false);}
 for(const key of ['Mod-Shift-f','Mod-Alt-f','Mod-Shift-m'])assert.equal(validateKeybinding('statistics',key,{},definitions).ok,false,key);
 const source=resolveKeybindings({source:null},definitions).find(item=>item.id==='source');assert.equal(source.binding,null);assert.deepEqual(source.effectiveBindings,['Mod-Shift-m']);
 const changed=resolveKeybindings({source:'Mod-Alt-y'},definitions).find(item=>item.id==='source');assert.deepEqual(changed.effectiveBindings,['Mod-Alt-y','Mod-Shift-m']);
});
test('freed application keys may be reassigned and simultaneous swaps are stable',()=>{
 const overrides={'format.italic':null};assert.equal(validateKeybinding('format.bold','Mod-i',overrides,definitions).ok,true);
 const swapped={'format.bold':'Mod-i','format.italic':'Mod-b'};assert.deepEqual(sanitizeKeybindings(swapped,definitions),swapped);
 assert.deepEqual(sanitizeKeybindings(Object.fromEntries(Object.entries(swapped).reverse()),definitions),swapped);
 const freed=resolveKeybindings({'format.bold':null,statistics:'Mod-b'},definitions);assert.equal(freed.find(item=>item.id==='format.bold').binding,null);assert.equal(freed.find(item=>item.id==='statistics').binding,'Mod-b');
});
test('corrupt settings, duplicate claims and cascading defaults deterministically recover',()=>{
 const collision={'format.bold':'Mod-Alt-y','format.italic':'Mod-Alt-y',save:'Mod-b'};assert.deepEqual(sanitizeKeybindings(collision,definitions),{});assert.deepEqual(sanitizeKeybindings(Object.fromEntries(Object.entries(collision).reverse()),definitions),{});
 const bad=JSON.parse('{"__proto__":{"polluted":true},"unknown":"Mod-Alt-y","workspaceSearch":null,"undo":"Mod-Alt-y","format.bold":"not a shortcut","statistics":"Mod-Alt-y","source":"Mod-Shift-m"}');
 assert.deepEqual(sanitizeKeybindings(bad,definitions),{statistics:'Mod-Alt-y',source:'Mod-Shift-m'});assert.equal({}.polluted,undefined);
 for(const input of [null,undefined,[],3,'bad'])assert.deepEqual(sanitizeKeybindings(input,definitions),{});
 assert.deepEqual(sanitizeKeybindings({'format.bold':' ',statistics:null,find:'Mod-f'},definitions),{'format.bold':null});
});
test('resolved payloads have unique effective bindings and do not mutate caller data',()=>{
 const overrides={'format.bold':'Mod-Alt-y'},snapshot=JSON.stringify(overrides),resolved=resolveKeybindings(overrides,definitions),claims=resolved.flatMap(item=>item.effectiveBindings);
 assert.equal(new Set(claims).size,claims.length);assert.equal(JSON.stringify(overrides),snapshot);assert.equal(resolved.length,definitions.length);assert.equal(resolved.find(item=>item.id==='format.bold').customized,true);assert.equal(resolved.find(item=>item.id==='workspaceSearch').binding,'Mod-Shift-f');
 const isolated=createKeybindingDefinitions([{id:'constructor',title:'Safe',group:'Other',shortcut:''}]);assert.equal(isolated[0].defaultBinding,null);assert.deepEqual(isolated[0].aliases,[]);
});

test('accessibility shortcuts and every dynamic reservation are exported for native validation',()=>{
 for(const binding of ['Mod-F5','Mod-Alt-F5','Mod-Alt-8','Mod-Alt-=','Mod-Alt-Shift-=','Mod-Alt--','Mod-Control-Alt-8','Mod-Control-Alt-,','Mod-Control-Alt-.','Mod-Alt-Shift-q','Mod-Shift-6']){assert.equal(validateKeybinding('statistics',binding,{},definitions).ok,false,binding);assert.ok(RESERVED_BINDINGS.includes(binding),binding);}
 for(let bits=0;bits<8;bits++)for(const key of ['Backspace','Delete','Home','End','PageUp','PageDown','Tab','Escape','Space',...(!(bits&2)?['ArrowLeft','ArrowRight','ArrowUp','ArrowDown']:[])]){const binding=['Mod',...(bits&1?['Control']:[]),...(bits&2?['Alt']:[]),...(bits&4?['Shift']:[]),key].join('-');assert.equal(validateKeybinding('statistics',binding,{},definitions).ok,false,binding);assert.ok(RESERVED_BINDINGS.includes(binding),binding);}
 for(const binding of RESERVED_BINDINGS)assert.equal(normalizeBinding(binding),binding,binding);
});

test('print-key migration preserves unrelated custom keys and avoids claiming their new quick-open key',()=>{const old={quickOpen:'Mod-p','format.bold':'Mod-Alt-y',statistics:'Mod-Control-o'},before=JSON.stringify(old),migrated=migrateLegacyKeybindings(old);assert.deepEqual(migrated,{'format.bold':'Mod-Alt-y',statistics:'Mod-Control-o',quickOpen:null});assert.equal(JSON.stringify(old),before);const resolved=resolveKeybindings(migrated,definitions);assert.equal(resolved.find(c=>c.id==='export').binding,'Mod-p');assert.equal(resolved.find(c=>c.id==='statistics').binding,'Mod-Control-o');assert.deepEqual(migrateLegacyKeybindings({'format.bold':'Mod-p',quickOpen:null}),{quickOpen:null});});
