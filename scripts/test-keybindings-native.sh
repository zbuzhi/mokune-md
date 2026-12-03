#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build/module-cache
KEYBINDINGS_NODE="${MOKUNE_NODE:-node}"
command -v "$KEYBINDINGS_NODE" >/dev/null || { echo 'Set MOKUNE_NODE or add Node.js to PATH.' >&2; exit 1; }
[[ -f dist/web/keybindings.json ]] || { echo 'Build the web editor before testing native shortcut parity.' >&2; exit 1; }
KEYBINDINGS_QA_DIR=$(mktemp -d "$PWD/.build/keybindings-native.XXXXXX")
trap 'rm -rf "$KEYBINDINGS_QA_DIR"' EXIT
cp dist/web/keybindings.json "$KEYBINDINGS_QA_DIR/keybindings.json"
python3 - "$KEYBINDINGS_QA_DIR" <<'PY'
import pathlib,sys
source=pathlib.Path('src/native/KeybindingsIntegration.swift').read_text()
assert '\nextension AppDelegate' in source
pathlib.Path(sys.argv[1],'KeybindingsModels.swift').write_text(source.split('\nextension AppDelegate',1)[0])
PY
"$KEYBINDINGS_NODE" --input-type=module - "$KEYBINDINGS_QA_DIR/keybindings.json" "$KEYBINDINGS_QA_DIR/corpus.json" <<'JS'
import {readFileSync,writeFileSync} from 'node:fs';
import {normalizeBinding,resolveKeybindings} from './src/web/keybindings-model.mjs';
const resource=JSON.parse(readFileSync(process.argv[2],'utf8'));
const parseValues=[...new Set([...resource.definitions.flatMap(definition=>[definition.defaultBinding,...definition.aliases]).filter(Boolean),...resource.reservedBindings,'Mod-Control-Alt-Shift-j','Mod--','Mod-F1','Mod-F12','Mod-F24','Mod-F0','Mod-F25','Mod-F01','Mod-F05','Mod-F+5','Mod-F0000005','Mod-a\u0301','Mod-a\uFE0F','Mod-a\u200D','Mod-1\uFE0F\u20E3','Control-Space','Mod-Shift','Mod-Alt-Shift-Alt-j','Shift-Mod-j','Mod-Command-j','Mod-A',' Mod-a','Mod-unknown','Mod-中','Mod-constructor','Mod-a b','Mod-Shift-{','Mod-?','Mod-Enter'])];
const validInputs=[{}, {'format.bold':'Mod-Alt-y'}, {'format.bold':'Mod-i','format.italic':'Mod-b'}, {'format.bold':null,statistics:'Mod-b'}, {source:null}, {source:null,statistics:'Mod-/'}, {source:'Mod-Shift-m'}, {undo:'Mod-z',redo:'Mod-Shift-z',workspaceSearch:'Mod-Shift-f'}, {statistics:null}, {find:'Mod-Alt-y',statistics:'Mod-f'}];
const commands=overrides=>Object.fromEntries(resolveKeybindings(overrides,resource.definitions).flatMap(definition=>definition.effectiveBindings.map(binding=>[binding,definition.id])));
const valid=validInputs.map((overrides,index)=>({name:'valid-'+index,overrides,commands:commands(overrides)}));
const invalid=[...resource.reservedBindings.map(binding=>({name:'reserved '+binding,overrides:{statistics:binding}})),{name:'ordinary conflict',overrides:{'format.bold':'Mod-i'}},{name:'duplicate custom claims',overrides:{'format.bold':'Mod-Alt-y','format.italic':'Mod-Alt-y'}},{name:'locked workspace',overrides:{workspaceSearch:null}},{name:'locked undo',overrides:{undo:'Mod-Alt-y'}},{name:'unknown command',overrides:{missing:'Mod-Alt-y'}},{name:'malformed value',overrides:{statistics:3}},{name:'F5 alias bypass',overrides:{statistics:'Mod-F05'}},{name:'F5 plus bypass',overrides:{statistics:'Mod-F+5'}},{name:'combining ASCII bypass',overrides:{statistics:'Mod-a\u0301'}}];
writeFileSync(process.argv[3],JSON.stringify({parses:parseValues.map(value=>({value,accepted:normalizeBinding(value)===value})),valid,invalid}));
JS
swiftc -swift-version 5 -module-cache-path .build/module-cache -framework AppKit "$KEYBINDINGS_QA_DIR/KeybindingsModels.swift" tests/keybindings-native/main.swift -o "$KEYBINDINGS_QA_DIR/test-keybindings-native"
"$KEYBINDINGS_QA_DIR/test-keybindings-native" "$KEYBINDINGS_QA_DIR/keybindings.json" "$KEYBINDINGS_QA_DIR/corpus.json"
