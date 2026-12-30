// Run with Node 20+ and Blood 0.0.26. Synthetic inputs only. The oracle
// reads the unchanged v59 source files, never app data or prior outputs.
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readdirSync, copyFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gates} from '../../reference/v59/assessment-data.mjs';
import {deriveDifferentials} from '../../reference/v59/differential-engine.mjs';
import {assessmentToolFields, assessmentToolSummary} from '../../reference/v59/assessment-tools.mjs';
import {evaluateBayesianModel} from '../../reference/v59/differential-models.mjs';

const tools = ['race', 'bnp', 'nihss', 'apgar', 'gcs', 'rass'];
const fields = tools.map(id=>id==='bnp' ? [] : assessmentToolFields(id).filter(f=>f.scored || ['RACE motor side','Apgar interval after birth'].includes(f.label)));
const directory = dirname(fileURLToPath(import.meta.url));
const cases = [];
const add = (...values) => cases.push(values.join('\t'));
const status = ['','present','absent','uncertain'];
for(const [index,gate] of gates.entries()){
    const inputs = [0,1,2,3].map(i=>String(i).repeat(gate.findings.length));
    for(let j=0;j<gate.findings.length;j++){
        inputs.push(gate.findings.map((_,i)=>i===j?'1':'0').join(''));
        inputs.push(gate.findings.map((_,i)=>String((i+j)%4)).join(''));
    }
    for(const states of new Set(inputs)) for(const Mode of ['Adult','Pediatric']){
        const findings = Object.fromEntries(gate.findings.map((f,i)=>[f.id,status[states[i]]]));
        const {candidates} = deriveDifferentials({run:{Mode},draftAssessment:{gates:[gate.id],findings}});
        const signature = candidates.map(c=>[c.id,c.supportCount,c.opposing.length,c.uncertain.length,c.missingCount].join(':')).join(',');
        add('gate',index,states,Mode,'#'+signature);
    }
}
const countReview = cases.length;
function score(tool,selections,prior='20'){
    const data = Object.fromEntries(fields[tool].map((f,i)=>[f.label,f.options[parseInt(selections[i],12)]]));
    const summary = assessmentToolSummary(tools[tool], data);
    const updated = tool===0 ? evaluateBayesianModel('race-lvo',{
        priorPercent: prior, confirmedContext:true, mode:'Adult',
        events:[{id:'s',type:'RACE assessment',t:1,data,mode:'Adult'}]
    }) : null;
    add('score',tool,selections,'_',prior,summary.label,updated?.posteriorPercent ?? -1,updated?.likelihoodRatio ?? -1);
}
// All numeric component combinations, both cortical input slots,
// and the unresolved and contradictory RACE side branches.
for(const side of '1234') for(const f of '123') for(const a of '123')
for(const l of '123') for(const gaze of '12') for(const aphasia of '123')
for(const agnosia of '123') score(0,side+f+a+l+gaze+aphasia+agnosia);

for (const tool of [0,2,3,4,5]){
    const rows = fields[tool];
    for(let i=0;i<rows.length;i++) for(let j=0;j<rows[i].options.length;j++){
        score(tool,rows.map((_,k)=>k===i?j.toString(12).toUpperCase():'1').join(''));
    }
}
for(const bnp of ['0','99.99','100','100.1','50000','0.25','>10','-1','1e2','ABC']){
    for(const prior of ['0', '.1', '1', '50', '99.99', '100', 'x']){
        const data = {'Test / investigation':'BNP', 'Investigation status':'Reviewed', Result:bnp, Units:'pg/mL'};
        const updated = evaluateBayesianModel('bnp-heart-failure',{
            priorPercent:prior, confirmedContext:true, mode:'Adult',
            events:[{id:'b',type:'Lab / investigation',t:2,data,mode:'Adult'}]
        });
        add('score',1,'02',bnp,prior,'_',updated.posteriorPercent ?? -1,updated.likelihoodRatio ?? -1);
    }
}
const temp = mkdtempSync(join(tmpdir(),'reason-v59-'));
try {
    for (const file of readdirSync(directory).filter(f=>f.endsWith('.blood')&&!f.endsWith('_tests.blood')&&f!=='package.blood')) {
        copyFileSync(join(directory,file),join(temp,file));
    }
    writeFileSync(join(temp,'package.blood'),'Package { name: "reason", entry: "reason.main" }\n');
    writeFileSync(join(temp,'cases.tsv'),cases.join('\n'));
    copyFileSync(join(directory,'parity-runner.blood.in'),join(temp,'main.blood'));
    execFileSync('blood', ['run'], {cwd:temp,stdio:'inherit'});
    console.log('v59 matched',countReview,'review lists and',cases.length-countReview,'assessment/model results.');
} finally {
    rmSync(temp,{recursive:true,force:true});
}
