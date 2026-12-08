'use strict';

const {CompanionState} = require('./state');

class SessionRouter {
  constructor(publish, now = Date.now) {
    this.publish = publish;
    this.now = now;
    this.lastInteraction = this.now();
    this.sessions = new Map();
    this.standalone = this.createState();
    this.unidentified = this.createState();
    this.active = this.unidentified;
  }

  createState() {
    const state = new CompanionState(view => {
      if (state === this.active) this.publish(view);
    }, this.now);
    return state;
  }

  forSession(id) {
    const existing = this.sessions.get(id);
    if (existing) this.sessions.delete(id);
    const state = existing || this.createState();
    this.sessions.set(id, state);
    if (this.sessions.size > 48) {
      for (const [key, candidate] of this.sessions) {
        if (candidate !== this.active) { this.sessions.delete(key); break; }
      }
    }
    return state;
  }

  display({attached, session = null, model = null, approval = false, busy = false}) {
    this.attached = attached;
    const state = !attached ? this.standalone : session ? this.forSession(session) : this.unidentified;
    const previous = this.active;
    this.active = state;
    if (previous !== state) state.interact(this.lastInteraction);
    if (previous !== state) {
      previous.setApprovalVisible(false);
      previous.setUiBusy(false, false);
    }
    state.setUiBusy(attached && busy);
    state.setApprovalVisible(Boolean(attached && session && approval));
    state.selectModel(attached ? model : null);
    if (previous !== state) state.update(true);
  }

  event(input) {
    // A request can be allowed immediately by policy or by the automatic reviewer.
    if (input.event === 'PermissionRequest') return;
    if (!this.attached) {
      this.standalone.event(input);
    } else if (typeof input.session_id === 'string' && input.session_id) {
      const session = this.forSession(input.session_id);
      session.event(input);
    }
  }

  update(force = false) { this.active.update(force); }
  interact() {
    this.lastInteraction = this.now();
    this.active.interact(this.lastInteraction);
  }
  reply(key) { this.interact(); this.active.reply(key); }
  poke() { this.interact(); this.active.poke(); }
}

module.exports = { SessionRouter };
