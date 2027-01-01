const test=require('node:test'),assert=require('node:assert/strict');
require('../shared/academic-year.js');
test('ano letivo começa em março e mantém o T4 até fevereiro',()=>{
 const {year,quarter,period,valid}=ResidAcademic;
 for(const [d,y,q] of [['2026-03-01',2026,1],['2026-06-01',2026,2],['2026-09-01',2026,3],['2026-12-31',2026,4],['2027-01-01',2026,4],['2027-02-28',2026,4],['2027-03-01',2027,1]]){
   assert.equal(year(d),y);assert.equal(quarter(d),q);
   assert.ok(period(y,q).start<=d&&period(y,q).end>=d);
 }
 assert.equal(period(2027,4).end,'2028-02-29');assert.equal(valid('2027-02-29'),false);
});
test('nota ausente, zero e limites sem trocar conceito',()=>{
 for(const cutoff of [5,7,9]){
   assert.equal(ResidAcademic.grade(cutoff),cutoff+',0');
   assert.notEqual(ResidAcademic.grade(cutoff-1/21),cutoff+',0');
 }
 assert.equal(ResidAcademic.grade(0),'0,0');assert.equal(ResidAcademic.grade(null),'—');
});
