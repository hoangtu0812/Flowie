import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAssignExplicitly, isAssignable, isBot, isGuest } from '../lib/team-roles';

test('Default assignee list hides VIEWERs and GUESTs of the issue team only', () => {
   const roles = { core: 'VIEWER', guests: 'GUEST', ops: 'MEMBER' } as const;
   assert.equal(isAssignable(roles, 'core'), false);
   assert.equal(isAssignable(roles, 'guests'), false);
   assert.equal(isAssignable(roles, 'ops'), true);
   assert.equal(isAssignable(roles, 'other'), true);
   assert.equal(isAssignable(roles, null), true);
   assert.equal(isAssignable(undefined, 'core'), true);
});

test('Explicit "More" pick lets GUEST through but still refuses VIEWER', () => {
   const roles = { core: 'VIEWER', guests: 'GUEST', ops: 'MEMBER' } as const;
   assert.equal(canAssignExplicitly(roles, 'core'), false);
   assert.equal(canAssignExplicitly(roles, 'guests'), true);
   assert.equal(canAssignExplicitly(roles, 'ops'), true);
   assert.equal(canAssignExplicitly(roles, 'other'), true);
   assert.equal(canAssignExplicitly(roles, null), true);
   assert.equal(canAssignExplicitly(undefined, 'core'), true);
});

test('Guest helper follows the GUEST role of the given team', () => {
   const roles = { guests: 'GUEST', ops: 'MEMBER' } as const;
   assert.equal(isGuest(roles, 'guests'), true);
   assert.equal(isGuest(roles, 'ops'), false);
   assert.equal(isGuest(roles, null), false);
   assert.equal(isGuest(undefined, 'guests'), false);
});

test('Bot badge follows the BOT role of the given team, or any team without one', () => {
   const roles = { core: 'BOT', ops: 'MEMBER' } as const;
   assert.equal(isBot(roles, 'core'), true);
   assert.equal(isBot(roles, 'ops'), false);
   assert.equal(isBot(roles), true);
   assert.equal(isBot({ ops: 'LEAD' }), false);
   assert.equal(isBot(undefined, 'core'), false);
});
