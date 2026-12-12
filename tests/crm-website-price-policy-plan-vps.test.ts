import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const script = fs.readFileSync(path.resolve(process.cwd(), 'ops/crm-website-price-policy-plan-vps.sh'), 'utf8');

test('VPS 0005 helper fetches the exact review SHA and uses a detached worktree', () => {
  assert.match(script, /git -C "\$APP" fetch --quiet origin "\$BRANCH"/);
  assert.match(script, /git -C "\$APP" worktree add --detach "\$WORKTREE" "\$SHA"/);
  assert.match(script, /REMOTE_SHA="\$\(git -C "\$APP" rev-parse FETCH_HEAD\)"/);
});

test('VPS 0005 helper captures only database env privately and forces read-only preview connections', () => {
  assert.match(script, /docker inspect "\$MAIN"/);
  assert.match(script, /shlex\.quote/);
  assert.match(script, /chmod 600 "\$ENV_FILE"/);
  assert.match(script, /export CRM_PREVIEW_MODE=1/);
  assert.match(script, /DATABASE_SCHEMA/);
  assert.match(script, /DATABASE_SSL/);
});

test('VPS helper only runs the plan command and cannot deploy, migrate or change Nginx', () => {
  assert.match(script, /migrate-website-price-policy\.ts plan "\$SHA"/);
  assert.doesNotMatch(script, /migrate-website-price-policy\.ts apply/);
  assert.doesNotMatch(script, /nginx|systemctl|docker run|docker rm|docker restart/i);
  assert.doesNotMatch(script, /npm ci|npm install/);
});
