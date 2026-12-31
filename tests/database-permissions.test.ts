import test from 'node:test';import assert from 'node:assert/strict';
import{localIdentity,runtimeEnvironment}from'../scripts/security/rehearse-roles.mjs';
import{tablePermissions,columnPermissions}from'../scripts/security/database-permissions.mjs';
test('role rehearsal rejects hosted, unexpected, wrong-port and non-bootstrap connections',()=>{
 const valid={DATABASE_URL:'postgresql://tpa_qa@127.0.0.1:55439/tpa_security_test_guard',TPA_DATABASE_NAME:'tpa_security_test_guard',DATABASE_SSL:'false'};
 assert.doesNotThrow(()=>localIdentity(valid));
 for(const url of ['postgresql://tpa_qa@example.com:55439/tpa_security_test_guard','postgresql://tpa_qa@127.0.0.1:5432/tpa_security_test_guard','postgresql://tpa_qa@127.0.0.1:55439/railway','postgresql://other@127.0.0.1:55439/tpa_security_test_guard'])assert.throws(()=>localIdentity({...valid,DATABASE_URL:url}));
 assert.throws(()=>localIdentity({...valid,TPA_DATABASE_NAME:'railway'}));
 assert.throws(()=>localIdentity({...valid,DATABASE_URL:valid.DATABASE_URL+'?options=-c%20role%3Dpostgres'}));
 const web=runtimeEnvironment({...valid,TPA_EMAIL_DATABASE_URL:'not-a-child-value',TPA_MIGRATION_DATABASE_URL:'never-runtime'},'web');assert.equal(web.TPA_EMAIL_DATABASE_URL,undefined);assert.equal(web.TPA_MIGRATION_DATABASE_URL,undefined);assert.notEqual(new URL(web.DATABASE_URL).username,'tpa_qa');
});

test('accounting and finance objects have reviewed web grants and stay private from workers',()=>{
 const expected: Record<string,string[]> = {
  ledger_groups:['SELECT','INSERT','UPDATE'],ledger_account_profiles:['SELECT','INSERT','UPDATE'],accounting_voucher_details:['SELECT','INSERT','UPDATE'],
  accounting_periods:['SELECT','INSERT','UPDATE'],ledger_accounts:['SELECT','INSERT'],
  journal_entries:['SELECT','INSERT','UPDATE'],journal_lines:['SELECT','INSERT','DELETE'],
  journal_history:['SELECT','INSERT'],journal_review_notes:['SELECT','INSERT'],
  finance_setup_sections:['SELECT','UPDATE'],finance_setup_history:['SELECT','INSERT'],
  finance_parties:['SELECT','INSERT'],finance_documents:['SELECT','INSERT','UPDATE'],
  finance_document_history:['SELECT','INSERT'],finance_document_evidence:['SELECT','INSERT'],
  finance_posting_control:['SELECT','UPDATE'],finance_posting_control_history:['SELECT','INSERT'],
 };
 for(const [table,verbs] of Object.entries(expected)){
  assert.deepEqual(tablePermissions.web['tpa.'+table],verbs);
  for(const worker of ['email','import'] as const)assert.equal(tablePermissions[worker]['tpa.'+table],undefined);
 }
 assert.deepEqual(columnPermissions.web,{'tpa.ledger_accounts':{UPDATE:['created_at']},'tpa.membership_payments':{UPDATE:['confirmed_at']}});
});

test('newsletter worker can recheck consent without changing subscribers or reading request history',()=>{
 for(const table of ['tpa.public_subscribers','tpa.public_subscription_tokens']){
  assert.deepEqual(tablePermissions.email[table],['SELECT']);
  assert.equal(tablePermissions.import[table],undefined);
  assert.ok(tablePermissions.web[table].includes('INSERT'));
  assert.ok(tablePermissions.web[table].includes('UPDATE'));
 }
 assert.equal(tablePermissions.email['tpa.public_subscription_requests'],undefined);
 assert.equal(tablePermissions.import['tpa.public_subscription_requests'],undefined);
 assert.deepEqual(tablePermissions.web['tpa.public_subscription_requests'],['INSERT','SELECT']);
});

test('historical event editing grants only the required web access and append-only revisions',()=>{
 assert.deepEqual(tablePermissions.web['tpa.historical_event_details'],['INSERT','SELECT','UPDATE']);
 assert.deepEqual(tablePermissions.web['tpa.historical_event_revisions'],['INSERT','SELECT']);
 for(const role of ['email','import'] as const)for(const table of ['tpa.historical_event_details','tpa.historical_event_revisions'])assert.equal(tablePermissions[role][table],undefined);
});
