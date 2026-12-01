import fs from 'node:fs';
const directory = new URL('./artifacts/b3-20261201/', import.meta.url);
const ledger = JSON.parse(fs.readFileSync(new URL('live-evaluation.json', directory), 'utf8'));
const findings = [];
for (const turn of ledger.turns) {
  if (turn.id === 'recovery' && /^Chào bạn/i.test(turn.reply)) findings.push({ case: turn.id, issue: 'repeated_greeting_on_followup' });
  if (/\[\d+\](?!\()/.test(turn.reply)) findings.push({ case: turn.id, issue: 'unmapped_numeric_citation_marker' });
  if (turn.id === 'price-policy' && !turn.reply.includes('https://vynxcloud.me/policies')) findings.push({ case: turn.id, issue: 'refund_question_missing_policy_navigation' });
}
const report = {
  technicalChecks: { pass: ledger.turns.filter(t => t.status === 'pass').length, total: ledger.turns.length },
  businessQualityAccepted: findings.length === 0,
  findings, additionalModelCalls: 0,
};
fs.writeFileSync(new URL('quality-review.json', directory), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
