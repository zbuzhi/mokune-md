import test from 'node:test';
import assert from 'node:assert/strict';
import {exportLayout,exportPageCSS,selectedPages} from '../src/web/export-layout.mjs';
test('export layout defaults to A4 and validates enumerated paper/orientation/margin',()=>{assert.deepEqual(exportLayout(),{paper:'a4',orientation:'portrait',margin:14,scale:'100',light:false,running:false});assert.deepEqual(exportLayout({exportPaper:'letter',exportOrientation:'landscape',exportMargin:25}),{paper:'letter',orientation:'landscape',margin:25,scale:'100',light:false,running:false});assert.deepEqual(exportLayout({exportPaper:'bad;',exportOrientation:'bad;',exportMargin:900}),exportLayout());assert.ok(exportPageCSS(exportLayout({exportPaper:'letter',exportOrientation:'landscape',exportMargin:20})).startsWith('@page{size:Letter landscape;margin:20mm}'));});

test('PDF scale is independent of editor width and accepts only known settings',()=>{
 for(const scale of ['80','90','100','110','120','fit','editor'])assert.equal(exportLayout({exportScale:scale}).scale,scale);
 for(const scale of [0,150,'100%','<script>',null])assert.equal(exportLayout({exportScale:scale}).scale,'100');
});
test('print range accepts Chinese punctuation, removes duplicates and preserves page order',()=>{
 assert.deepEqual(selectedPages('  ',8),[]);
 assert.deepEqual(selectedPages('5，1 - 3, 2, 4—5',8),[1,2,3,4,5]);
 assert.deepEqual(selectedPages('１－３、５',8),[1,2,3,5]);
 assert.deepEqual(selectedPages('1, 300',300),[1,300]);
 for(const value of ['0','2-1','1-8','1,',',3','4.5','2 -','-1','1x','1, 2, ?'])assert.throws(()=>selectedPages(value,7));
 assert.throws(()=>selectedPages('1',0));
});
