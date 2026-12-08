'use strict';

// Each persona can choose a different expression for the same event.
const expressions = {
  standby:     [1,  ['我在这儿～', '准备好了！'],             ['我在。', '随时可以开始。']],
  thinking:    [8,  ['让我想想…', '我理一理思路…'],            ['我先梳理一下。', '我在推敲这一步。']],
  tool:        [3,  ['我来用 {tool} 看看！', '让 {tool} 帮个忙～'], ['正在使用 {tool}。', '我用 {tool} 核查一下。']],
  continue:    [8,  ['好，接着来～', '下一步！'],               ['结果收到了，继续。', '我接着处理。']],
  confirm:     [6,  ['等等，这步要你点个头！', '看一下授权提示吧。'], ['这一步需要你的确认。', '我会等你确认后继续。']],
  done:        [2,  ['搞定啦！', '这轮圆满结束！'],             ['处理好了。', '这一轮已完成。']],
  error:       [5,  ['唔，这一步没成功。', '这里绊了一下…'],      ['这一步失败了。', '遇到一个错误。']],
  repeatError: [10, ['又撞到铁盆了…', '第二次了，先缓一缓。'],    ['同一个问题又出现了，先停下来核查。', '连续失败了。我先检查出错的步骤。']],
  subStart:    [3,  ['分身出发了！', '我让分身去看一眼。'],       ['已把一部分交给分身。', '分身在并行处理。']],
  subStop:     [2,  ['分身回来了！', '分身做完啦～'],            ['分身已完成。', '已收到分身的结果。']],
  compact:     [10, ['让我把记忆收拾一下…', '前面的东西有点多！'],  ['我在整理上下文。', '我先收拢前面的信息。']],
  compactDone: [8,  ['收拾好了，继续吧！', '腾出地方啦。'],        ['上下文整理完毕。', '可以继续了。']],
  bye:         [1,  ['下次见～', '我先歇一会儿！'],              ['这轮先到这里。', '下次见。']],
  idleSmile:   [2,  ["我在这儿伸个懒腰～", "发会儿呆也不错。"], ["我在。"]],
  drift:       [9,  ['还没消息，再等等…', '唔，这一步等得有点久。'], ['我还在推敲关键的一步。', '这一步还没有结论，我会继续核对。']],
  sleep:       [12, ['哈啊……我眯一会儿。', '唔……伸个懒腰。', '等你回来再叫我～'], ['有点困了。我先休息片刻。', '我在这儿，回来时叫我。', '先安静待一会儿。']],
  interrupt:   [11, ['好，先停一下。', '收到，暂停！'],          ['已暂停。', '我停在这里。']],
  interruptTool:[7, ['工具也停下来啦。', '这一步先放下吧。'],      ['工具执行已中断。', '我停在工具这一步。']],
  quota:       [10, ['额度用完啦，这轮先停在这里。', '唔，没有可用额度了。'], ['额度已耗尽，本轮暂停。', '这轮停在这里，当前额度已达上限。']],
  pokeBusy:    [8,  ['听到啦，我还在忙这一步～', '等我把手头这步做完！', '我边想边听着呢。'], ['我在，手上的步骤仍在进行。', '收到，我先处理完这一步。', '可以，等我收个尾。']],
  pinned:      [3,  ['好，这儿就是我的位置！', '钉好了，我待在这里。'], ['位置已固定。', '好，我留在这里。']],
  unpinned:    [2,  ['松开啦，可以挪窝了！', '现在又能拖着我走啦。'], ['位置已解锁。', '现在可以拖动。']],
  moved:       [2,  ['这个位置也不错！', '搬到新地方啦～'], ['位置已调整。', '我在这里继续。']],
  pokeHappy:   [2,  ['嘿嘿。', '我在呢！', '找我呀？', '嗨～我抬头了！'], ['嗯，我在。', '我听到了。', '我正在听。', '你好，请说。']],
  pokeProud:   [3,  ['又来？', '哼哼。', '这次我有准备！'], ['第三次了。', '我有在数。', '你还打算再戳一下？']],
  pokeBlank:   [7,  ['……', '你在数次数吗？', '我先假装没看到。'], ['……', '还有事吗？', '我听见了，可以停了。']],
  pokeAngry:   [4,  ['要生气啦！', '戳够了吗？', '给我一点喘气的时间嘛！'], ['请停一下。', '别再戳了。', '让我安静一会儿。']],
  pokeBowl:    [10, ['戴上铁盆再说。', '铁盆护体！', '当当！敲到盆了吧。'], ['我需要一点安静。', '先休息片刻。', '等一会儿再叫我。']],
};

const astraFrames = {
  tool: 8, subStart: 1, subStop: 1, compact: 8, compactDone: 1,
  drift: 8, repeatError: 7, quota: 7, interrupt: 1, pinned: 1,
  unpinned: 1, moved: 1, pokeProud: 1, pokeBowl: 7,
};

function familyFor(model) {
  return /(?:^|[-_/])(sol|astra)(?:$|[-_/])/i.exec(model || '')?.[1].toLowerCase() ?? null;
}

class CompanionState {
  constructor(publish, now = Date.now) {
    this.publish = publish;
    this.now = now;
    this.session = null;
    this.turn = null;
    this.activity = this.now();
    this.lastInteraction = this.activity;
    this.running = null;
    this.lastMessage = 0;
    this.pokes = 0;
    this.lastPoke = -Infinity;
    this.errors = 0;
    this.waiting = false;
    this.selectedModel = null;
    this.closedTurn = null;
  }

  setApprovalVisible(visible) {
    if (visible === Boolean(this.approvalVisible)) return;
    this.approvalVisible = visible;
    this.update();
  }

  setUiBusy(busy, clearWork = true) {
    if (busy === Boolean(this.uiBusy)) return;
    this.uiBusy = busy;
    if (!busy && clearWork) {
      this.running = null;
      if (['tool', 'subStart', 'compact'].includes(this.reaction?.key)) this.reaction = null;
    }
    if (busy && ['standby', 'bye', 'done'].includes(this.reaction?.key)) this.reaction = null;
    this.update();
  }

  selectModel(model) {
    if (model === this.selectedModel) return;
    this.selectedModel = model;
    this.update();
  }

  event(input) {
    const {event, session_id: session, turn_id: turn, agent_id: agent, model} = input;
    if (agent && ['PreModelRequest', 'PostModelRequest', 'Stop', 'Interrupt'].includes(event)) return;
    const opening = event === 'SessionStart' || event === 'UserPromptSubmit';
    if (opening && session && session !== this.session) {
      this.session = session;
      this.turn = null;
      this.closedTurn = null;
      this.errors = 0;
      this.blocked = false;
      this.running = null;
      this.reaction = null;
      this.waiting = false;
    }
    if (session && this.session && session !== this.session) return;
    if (session && !this.session) this.session = session;
    const starting = opening || event === 'PreModelRequest';
    if (turn && turn === this.closedTurn && !opening) return;
    if (turn && this.turn && turn !== this.turn && (!starting || (event === 'PreModelRequest' && this.running))) return;
    if (event === 'PreModelRequest' && turn && turn !== this.turn && this.blocked) {
      this.blocked = false;
      if (this.reaction?.key === 'quota') this.reaction = null;
    }
    if (turn) this.turn = turn;
    if (!agent && event !== 'SubagentStart' && event !== 'SubagentStop' && model) {
      this.model = model;
    }
    this.activity = this.now();
    switch (event) {
      case 'SessionStart': this.running = null; this.waiting = false; this.react('standby'); break;
      case 'UserPromptSubmit':
        this.running = 'thinking'; this.waiting = false; this.blocked = false; this.reaction = null; break;
      case 'PreModelRequest': this.running = 'thinking'; this.waiting = false; break;
      case 'PostModelRequest':
        if (input.failure_kind === 'quota') this.pauseForQuota();
        else if (input.status === 'cancelled') {
          this.closedTurn = this.turn; this.turn = null;
          this.running = null; this.waiting = false;
          this.react('interrupt');
        } else if (input.status === 'failed' || input.raw_error) this.fail();
        else if (input.status === 'completed') { this.errors = 0; this.blocked = false; }
        break;
      case 'PreToolUse':
        this.tool = input.tool_name || '工具'; this.running = 'tool'; this.waiting = false;
        this.react('tool', 1800); break;
      case 'PostToolUse': this.running = 'continue'; this.waiting = false; break;
      case 'PermissionRequest': this.waiting = true; break;
      case 'Stop':
        this.closedTurn = this.turn; this.turn = null;
        this.running = null; this.waiting = false;
        if (input.failure_kind === 'quota') this.pauseForQuota();
        else if (this.blocked) break;
        else if (input.raw_error) this.fail();
        else if (!['error', 'repeatError'].includes(this.reaction?.key)) {
          this.errors = 0;
          this.react('done');
        }
        break;
      case 'Interrupt':
        this.closedTurn = this.turn; this.turn = null;
        this.react(this.running === 'tool' ? 'interruptTool' : 'interrupt');
        this.running = null; this.waiting = false; break;
      case 'SubagentStart': this.react('subStart'); break;
      case 'SubagentStop': this.react('subStop'); break;
      case 'PreCompact': this.react('compact'); break;
      case 'PostCompact': this.react('compactDone', 2000); break;
      case 'SessionEnd':
        this.running = null; this.waiting = false;
        if (!this.blocked) this.react('bye');
        this.session = null; this.turn = null; break;
      default: return;
    }
    this.update();
  }

  pauseForQuota() {
    this.running = null;
    this.waiting = false;
    this.blocked = true;
    this.react('quota', 9000);
  }

  fail() {
    this.errors += 1;
    this.react(this.errors >= 2 ? 'repeatError' : 'error', 6500);
  }

  react(key, duration = 3500) {
    this.reaction = {key, end: this.now() + duration};
  }

  interact(at = this.now()) {
    this.lastInteraction = at;
    this.update();
  }

  reply(key) {
    this.react(key, 3000);
    this.update(false, true);
  }

  poke() {
    const now = this.now();
    this.pokes = now - this.lastPoke <= 6000 ? this.pokes + 1 : 1;
    this.lastPoke = now;
    const sequence = [this.running ? 'pokeBusy' : 'pokeHappy','pokeHappy','pokeProud','pokeBlank','pokeAngry','pokeAngry','pokeBowl'];
    this.reply(sequence[Math.min(this.pokes, sequence.length) - 1]);
  }

  update(force = false, refreshLine = false) {
    const now = this.now();
    if (this.reaction && now >= this.reaction.end) this.reaction = null;
    const elapsed = now - this.activity;
    // An interrupted transport may never deliver the matching Stop or tool response.
    if (this.waiting && elapsed >= 120_000) { this.waiting = false; this.running ??= 'thinking'; }
    if (this.running && elapsed >= 180_000) { this.running = null; this.turn = null; }
    const model = this.selectedModel || this.model;
    const family = familyFor(model);
    const sleepy = now - this.lastInteraction >= 300_000 && !this.uiBusy && !(family === 'astra' && this.running);
    const key = (this.waiting || this.approvalVisible) ? 'confirm' : this.reaction?.key ??
      (sleepy ? 'sleep' : this.blocked ? 'quota'
        : this.running ? (elapsed >= 30_000 ? 'drift' : this.running) : this.uiBusy ? 'thinking'
          : family !== 'astra' && now - this.lastInteraction >= 60_000 && now - this.lastInteraction < 64_000
            ? 'idleSmile' : 'standby');
    const rotate = Boolean(this.running || this.uiBusy) && key !== 'confirm' && !(family === 'astra' && key === 'drift') && now - this.lastMessage >= 15_000;
    const changed = key !== this.key || family !== this.sentFamily || (key === 'tool' && this.spokenTool !== this.tool);
    if (changed || rotate || refreshLine || !this.message) {
      const [frame, sol, astra] = expressions[key];
      const options = family === 'astra' ? astra : sol;
      const alternatives = options.filter(option => option !== this.template);
      this.template = alternatives[Math.floor(Math.random() * alternatives.length)] || options[0];
      this.frame = String(family === 'astra' ? (astraFrames[key] ?? frame) : frame).padStart(2, '0');
      this.message = this.template.replace('{tool}', () => this.tool || '工具');
      this.lastMessage = now;
      this.spokenTool = this.tool;
    }
    if (force || changed || rotate || refreshLine || this.sentModel !== model) {
      this.key = key;
      this.sentModel = model;
      this.sentFamily = family;
      this.publish({family, model, frame: this.frame, message: this.message, key});
    }
  }
}

module.exports = { CompanionState, familyFor };
