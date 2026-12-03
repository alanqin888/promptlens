(function () {
'use strict';

/* ============================================================
   PromptLens · 视频提示词提炼（MVP）
   规则提炼打底；可选 BYOK（OpenAI 兼容接口）走 LLM，失败回落规则。
   数据只存在本机 localStorage。无后端、无外部默认调用。
   ============================================================ */

/* ---------- 工具关键词库 ---------- */
var TOOL_KEYWORDS = [
  { name: 'Grok Bot', re: /grok\s*@?\s*bot/i },
  { name: 'MiniMax', re: /minimax|海螺/i },
  { name: 'Suno', re: /suno/i },
  { name: 'Seedance', re: /seedance/i },
  { name: 'Seed Audio', re: /seed\s*audio/i },
  { name: 'Sora', re: /\bsora\b/i },
  { name: 'Runway', re: /runway/i },
  { name: 'Kling', re: /kling|可灵/i },
  { name: 'Pika', re: /\bpika\b/i },
  { name: 'Luma', re: /\bluma\b/i },
  { name: 'Midjourney', re: /midjourney|\bMJ\b/i },
  { name: 'Mygo', re: /mygo/i },
  { name: 'Claude', re: /claude/i },
  { name: 'ChatGPT', re: /chatgpt|\bGPT\b/i },
  { name: 'Gemini', re: /gemini/i },
  { name: 'Kiro', re: /kiro/i },
  { name: 'CapCut', re: /capcut|剪映/i },
  { name: '即梦', re: /即梦|dreamina/i },
  { name: '豆包', re: /豆包|doubao/i },
  { name: 'Vidu', re: /vidu/i },
  { name: 'Hailuo', re: /hailuo/i },
  { name: 'Antigravity', re: /antigravity/i },
  { name: 'Kimi', re: /kimi/i },
  { name: 'DeepSeek', re: /deepseek/i }
];

/* ---------- 场景推断 ---------- */
var SCENARIO_RULES = [
  { name: 'AI 音乐视频', re: /music video|音乐视频|歌手|歌曲|配乐|\bMV\b/i },
  { name: '视频配音与音效', re: /配音|音效|对白|口型|\bdub\b/i },
  { name: '海报设计', re: /海报|封面|poster/i },
  { name: '3D 建模', re: /3D|建模|零件|组装/i },
  { name: 'AI 短片', re: /短片|电影|分镜/i },
  { name: '短视频制作', re: /短视频|口播|短剧|直播/i }
];

function detectTools(text) {
  var found = [];
  TOOL_KEYWORDS.forEach(function (t) {
    if (t.re.test(text) && found.indexOf(t.name) === -1) found.push(t.name);
  });
  return found;
}

function inferScenario(text, tools) {
  for (var i = 0; i < SCENARIO_RULES.length; i++) {
    if (SCENARIO_RULES[i].re.test(text)) return SCENARIO_RULES[i].name;
  }
  if (tools.indexOf('Suno') !== -1 || tools.indexOf('Seed Audio') !== -1) return '视频配音与音效';
  if (tools.indexOf('Mygo') !== -1) return '海报设计';
  return 'AI 视频创作';
}

/* ---------- 显式提示词提取 ---------- */
function extractExplicitPrompt(text) {
  var lines = text.split(/\r?\n/);
  var candidates = [];

  // 1. 代码块 ```...```
  var codeBlocks = text.match(/```[\s\S]*?```/g) || [];
  codeBlocks.forEach(function (b) {
    var inner = b.replace(/```[a-zA-Z]*\n?/, '').replace(/```$/, '').trim();
    if (inner.length >= 10) candidates.push(inner);
  });

  // 2. 引用块 > ...
  var quoteLines = lines.filter(function (l) { return /^\s*>/.test(l); })
    .map(function (l) { return l.replace(/^\s*>\s?/, ''); });
  if (quoteLines.length) {
    var q = quoteLines.join('\n').trim();
    if (q.length >= 10) candidates.push(q);
  }

  // 3. Prompt:/提示词： 开头，后续非空行跟进，直到空行或新段落标记
  for (var i = 0; i < lines.length; i++) {
    var m = lines[i].match(/^\s*(?:prompt|提示词)\s*[:：]\s*(.*)$/i);
    if (m) {
      var parts = [];
      if (m[1].trim()) parts.push(m[1].trim());
      for (var j = i + 1; j < lines.length; j++) {
        var lj = lines[j].trim();
        if (!lj) break;
        if (/^(工具|workflow|步骤|适用|来源|作者)\s*[:：]/.test(lj)) break;
        parts.push(lj);
      }
      var joined = parts.join('\n').trim();
      if (joined.length >= 10) candidates.push(joined);
    }
  }

  // 4. 成段引号 “...” / 「...」 / "..."（较长的描述性段落）
  var quoted = text.match(/[“「"]([^”」"]{20,})[”」"]/g) || [];
  quoted.forEach(function (q) {
    candidates.push(q.replace(/[“「"]/g, '').replace(/[”」"]/g, '').trim());
  });

  if (!candidates.length) return null;
  candidates.sort(function (a, b) { return b.length - a.length; });
  return candidates[0];
}

/* ---------- Workflow 步骤提取 ---------- */
function extractWorkflow(text) {
  var lines = text.split(/\r?\n/);
  var steps = [];
  lines.forEach(function (raw) {
    var l = raw.trim();
    if (!l) return;
    // 序号步骤：1. / 1、/ ① / - / •
    var numbered = l.match(/^(?:\d+[.、．）\)]|[①②③④⑤⑥⑦⑧⑨⑩]|[-•·])\s+(.+)$/);
    if (numbered) { steps.push(numbered[1].trim()); return; }
    // 箭头链：A → B → C，拆成一步
    if (/→|->/.test(l) && l.length > 4 && l.length < 200) { steps.push(l); return; }
    // 顺序词开头
    if (/^(首先|然后|接着|再|最后|第一步|第二步|第三步|先|接下来)/.test(l)) steps.push(l);
  });
  // 去重、去提示词行、去纯链接行
  var seen = {};
  steps = steps.filter(function (s) {
    if (seen[s] || /^(prompt|提示词)\s*[:：]/i.test(s)) return false;
    if (/^https?:\/\//.test(s)) return false;
    seen[s] = true;
    return true;
  });
  return steps.slice(0, 10);
}

/* ---------- 来源提取 ---------- */
function extractSource(text) {
  var urlM = text.match(/https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/[^\s)）】]+/);
  var url = urlM ? urlM[0].replace(/[。,.]+$/, '') : '';
  // 作者优先从 x.com 链接取（/handle/status/…），比文中第一个 @ 更准
  var handleM = url.match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]+)\/status\//);
  var authorM = text.match(/@([A-Za-z0-9_]{1,15})/);
  return {
    author: handleM ? '@' + handleM[1] : (authorM ? '@' + authorM[1] : ''),
    url: url
  };
}

/* ---------- 反推提示词模板 ---------- */
function inferPromptTemplate(tools, workflow, scenario) {
  var toolStr = tools.length ? tools.join('、') : 'AI 工具';
  var wf = workflow.length ? workflow.join('；') : '';
  var base = '';
  if (scenario === 'AI 音乐视频') {
    base = '制作一支 AI 音乐视频：先定主角形象与整体画风（写清年代、色调、镜头语言），' +
      '用' + toolStr + '生成风格统一的关键帧图片，再把图片转成视频片段' +
      (wf ? '，流程是：' + wf : '') +
      '；配乐单独生成，全程保持角色形象与画风一致，最后剪辑成片。';
  } else if (scenario === '视频配音与音效') {
    base = '给一段无声视频配音：先用' + toolStr + '看懂画面内容，再配对白、音效和音乐；' +
      '多人戏每人给一段录音定音色，对齐口型、动作与镜头切换，单次生成控制在 6 分钟内。';
  } else if (scenario === '海报设计') {
    base = '把一段文字做成海报：用' + toolStr + '一键生成，字体只用开源字体，' +
      '让 AI 按文字内容配版式、配色与视觉元素，挑一张最顺眼的再微调。';
  } else if (scenario === '3D 建模') {
    base = '用' + toolStr + '做 3D 建模：先描述底板与整体结构，再逐个生成零件，' +
      '最后组装；每一步都写清尺寸、比例与连接方式，生成失败就换更具体的描述重试。';
  } else {
    base = '用' + toolStr + '做' + scenario + '：先写清主角、画风与整体基调' +
      (wf ? '，按这个流程走：' + wf : '') +
      '；全程保持风格一致，生成后挑最好的再微调。';
  }
  return base;
}

/* ---------- 主提炼函数（规则版） ---------- */
function extractPost(text) {
  var tools = detectTools(text);
  var scenario = inferScenario(text, tools);
  var workflow = extractWorkflow(text);
  var explicit = extractExplicitPrompt(text);
  var src = extractSource(text);
  var prompt, promptIsInferred;
  if (explicit) {
    prompt = explicit;
    promptIsInferred = false;
  } else {
    prompt = inferPromptTemplate(tools, workflow, scenario);
    promptIsInferred = true;
  }
  return {
    prompt: prompt,
    promptIsInferred: promptIsInferred,
    tools: tools,
    workflow: workflow,
    scenario: scenario,
    author: src.author,
    sourceUrl: src.url
  };
}

/* ---------- LLM 提炼（BYOK，可选） ---------- */
function extractWithLLM(text, settings) {
  var endpoint = (settings.endpoint || 'https://api.openai.com/v1').replace(/\/$/, '');
  var model = settings.model || 'gpt-4o-mini';
  var sys = '你是一个视频提示词提炼助手。用户粘贴一条社交媒体帖子，你把它拆成一张结构化卡片，只输出 JSON，不要多余文字。字段：' +
    '{"prompt":"提示词原文；如果帖子没有显式提示词，就根据工具、流程和场景反推一段可复用的提示词模板，并在 promptIsInferred 写 true",' +
    '"promptIsInferred":false,' +
    '"tools":["工具名", "..."],' +
    '"workflow":["步骤1", "步骤2"],' +
    '"scenario":"适用场景，一句话",' +
    '"author":"@作者名，没有就空字符串",' +
    '"sourceUrl":"原文链接，没有就空字符串"}';
  return fetch(endpoint + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + settings.key },
    body: JSON.stringify({
      model: model,
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: text }
      ],
      temperature: 0.3
    })
  }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).then(function (data) {
    var content = data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content : '';
    var jsonText = content.replace(/```json|```/g, '').trim();
    var parsed = JSON.parse(jsonText);
    return {
      prompt: String(parsed.prompt || ''),
      promptIsInferred: !!parsed.promptIsInferred,
      tools: Array.isArray(parsed.tools) ? parsed.tools : [],
      workflow: Array.isArray(parsed.workflow) ? parsed.workflow : [],
      scenario: String(parsed.scenario || 'AI 视频创作'),
      author: String(parsed.author || ''),
      sourceUrl: String(parsed.sourceUrl || '')
    };
  });
}

/* ---------- 存储（localStorage，浏览器外安全降级） ---------- */
var LS_CARDS = 'promptlens.cards.v1';
var LS_SETTINGS = 'promptlens.settings.v1';
var LS_SEEDED = 'promptlens.seeded.v1';
var memStore = {};

function lsGet(key) {
  try { return window.localStorage.getItem(key); }
  catch (e) { return memStore[key] || null; }
}
function lsSet(key, val) {
  try { window.localStorage.setItem(key, val); }
  catch (e) { memStore[key] = val; }
}
function loadCards() {
  try { return JSON.parse(lsGet(LS_CARDS) || '[]'); } catch (e) { return []; }
}
function saveCards(cards) { lsSet(LS_CARDS, JSON.stringify(cards)); }
function loadSettings() {
  try { return JSON.parse(lsGet(LS_SETTINGS) || '{}'); } catch (e) { return {}; }
}
function saveSettings(s) { lsSet(LS_SETTINGS, JSON.stringify(s)); }

/* ---------- 种子示例（首次打开写入） ---------- */
var SEED_CARDS = [
  {
    id: 'seed-ada',
    title: 'AI 音乐视频 · 虚拟歌手 Ada',
    prompt: '制作一支 AI 音乐视频：主角是一位虚拟歌手，先定她的性格与审美偏好；用 Grok Bot 监督全流程，生成 257 张风格统一的关键帧图片，再用 MiniMax H3 把其中 66 条做成动画、其余转成视频片段，共 169 条；配乐用 Suno 生成 2 首歌；全程保持角色形象与画风一致，剪辑成约 2:38 的成片。',
    promptIsInferred: true,
    tools: ['Grok Bot', 'MiniMax', 'Suno'],
    workflow: [
      '生成 257 张风格统一的关键帧图片',
      '169 条视频片段（66 条用 MiniMax H3 做动画）',
      '用 Suno 生成 2 首配乐',
      '剪辑合成 2:38 音乐视频；总计 920M+ tokens'
    ],
    scenario: 'AI 音乐视频',
    author: '@dvorahfr',
    sourceUrl: 'https://x.com/dvorahfr/status/2127779502851870937',
    createdAt: '2026-12-01'
  },
  {
    id: 'seed-poster',
    title: '海报设计 · Mygo 一键出海报',
    prompt: '把一段文字做成海报：选中文本，用 Mygo 一键生成，字体只用开源字体，让 AI 按文字内容配版式、配色与视觉元素，挑一张最顺眼的再微调。',
    promptIsInferred: true,
    tools: ['Mygo'],
    workflow: [
      '选中任意文本',
      '按快捷键生成海报',
      '字体全用开源字体，海报由 AI 设计',
      '再打磨一下，预计周末开源'
    ],
    scenario: '海报设计',
    author: '@vista8',
    sourceUrl: 'https://x.com/vista8/status/2127884888040944053',
    createdAt: '2026-12-02'
  },
  {
    id: 'seed-audio',
    title: '视频配音与音效 · Seed Audio 1.5',
    prompt: '给一段无声视频配音：先用 Seed Audio 1.5 看懂画面内容，再配对白、音效和音乐；多人戏每人给一段录音定音色，单次生成控制在 6 分钟内，对齐口型、动作与镜头切换。',
    promptIsInferred: true,
    tools: ['Seed Audio', 'Grok Bot'],
    workflow: [
      '给无声视频配对白、音效和音乐',
      '单次生成最长 6 分钟',
      '最多 6 段声音参考定音色',
      '支持 30 种语言，口型、动作、镜头切换对齐'
    ],
    scenario: '视频配音与音效',
    author: '@xiaohu',
    sourceUrl: 'https://x.com/xiaohu/status/2127431043032707225',
    createdAt: '2026-12-01'
  }
];

function seedIfNeeded() {
  if (lsGet(LS_SEEDED)) return loadCards();
  var cards = SEED_CARDS.slice();
  saveCards(cards);
  lsSet(LS_SEEDED, '1');
  return cards;
}

/* ---------- 导出 ---------- */
function cardToMarkdown(card) {
  var lines = [];
  lines.push('## ' + card.title);
  lines.push('');
  lines.push('- 提示词' + (card.promptIsInferred ? '（反推）' : '') + '：' + card.prompt);
  lines.push('- 工具：' + (card.tools.join('、') || '未识别'));
  lines.push('- Workflow：');
  card.workflow.forEach(function (s, i) { lines.push('  ' + (i + 1) + '. ' + s); });
  lines.push('- 适用场景：' + card.scenario);
  lines.push('- 来源：' + (card.author || '') + (card.sourceUrl ? ' ' + card.sourceUrl : ''));
  return lines.join('\n');
}

function makeId() {
  return 'card-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}

/* ---------- 浏览器 UI ---------- */
var copyTextRef = null; // 供 Node 测试引用（copyText 在下方块级作用域内定义）
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  var cards = [];
  var currentResult = null;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function copyText(text, btn) {
    function done() { if (btn) { var t = btn.textContent; btn.textContent = '已复制'; setTimeout(function () { btn.textContent = t; }, 1200); } }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }
  copyTextRef = copyText;

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function refreshToolFilter() {
    var sel = document.getElementById('filter-tool');
    var cur = sel.value;
    var tools = {};
    cards.forEach(function (c) { c.tools.forEach(function (t) { tools[t] = true; }); });
    sel.innerHTML = '<option value="">全部工具</option>' +
      Object.keys(tools).sort().map(function (t) {
        return '<option value="' + esc(t) + '"' + (t === cur ? ' selected' : '') + '>' + esc(t) + '</option>';
      }).join('');
  }

  function renderCards() {
    var q = (document.getElementById('search').value || '').trim().toLowerCase();
    var tool = document.getElementById('filter-tool').value;
    var list = cards.filter(function (c) {
      if (tool && c.tools.indexOf(tool) === -1) return false;
      if (!q) return true;
      var hay = [c.title, c.prompt, c.scenario, c.author, c.tools.join(' '), c.workflow.join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });
    document.getElementById('card-count').textContent = '共 ' + cards.length + ' 张' + (list.length !== cards.length ? '，显示 ' + list.length + ' 张' : '');
    document.getElementById('empty-hint').classList.toggle('hidden', cards.length > 0);
    var box = document.getElementById('cards');
    box.innerHTML = list.map(function (c) {
      return '<article class="card" data-id="' + esc(c.id) + '">' +
        '<h3>' + esc(c.title) + '</h3>' +
        '<div class="chips">' + c.tools.map(function (t) { return '<span class="chip">' + esc(t) + '</span>'; }).join('') + '</div>' +
        '<div class="prompt">' + esc(c.prompt) +
        (c.promptIsInferred ? ' <span class="badge inferred">反推</span>' : ' <span class="badge">原文</span>') + '</div>' +
        '<p class="meta"><b>Workflow：</b>' + esc(c.workflow.join(' → ') || '未识别') + '</p>' +
        '<p class="meta"><b>适用：</b>' + esc(c.scenario) + '</p>' +
        (c.sourceUrl
          ? '<p class="src">' + esc(c.author || '') + ' <a href="' + esc(c.sourceUrl) + '" target="_blank" rel="noopener">原文链接 ↗</a></p>'
          : (c.author ? '<p class="src">' + esc(c.author) + '</p>' : '')) +
        '<div class="actions">' +
        '<button class="btn small act-copy">复制提示词</button>' +
        '<button class="btn small act-md">复制 Markdown</button>' +
        '<button class="btn small act-del">删除</button>' +
        '</div></article>';
    }).join('');
    box.querySelectorAll('.card').forEach(function (el) {
      var id = el.getAttribute('data-id');
      var card = cards.find(function (c) { return c.id === id; });
      if (!card) return;
      el.querySelector('.act-copy').addEventListener('click', function (e) { copyText(card.prompt, e.target); });
      el.querySelector('.act-md').addEventListener('click', function (e) { copyText(cardToMarkdown(card), e.target); });
      el.querySelector('.act-del').addEventListener('click', function () {
        if (!confirm('删除这张卡？')) return;
        cards = cards.filter(function (c) { return c.id !== id; });
        saveCards(cards); refreshToolFilter(); renderCards();
      });
    });
  }

  function fillResultForm(r) {
    currentResult = r;
    document.getElementById('f-prompt').value = r.prompt;
    var badge = document.getElementById('prompt-badge');
    badge.textContent = r.promptIsInferred ? '反推' : '原文';
    badge.className = 'badge' + (r.promptIsInferred ? ' inferred' : '');
    document.getElementById('f-tools').value = r.tools.join('，');
    document.getElementById('f-workflow').value = r.workflow.join('\n');
    document.getElementById('f-scenario').value = r.scenario;
    document.getElementById('f-author').value = r.author;
    document.getElementById('f-source').value = r.sourceUrl;
    document.getElementById('result-panel').classList.remove('hidden');
    document.getElementById('result-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function readResultForm() {
    var tools = document.getElementById('f-tools').value.split(/[,，、]/).map(function (s) { return s.trim(); }).filter(Boolean);
    var workflow = document.getElementById('f-workflow').value.split(/\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    var scenario = document.getElementById('f-scenario').value.trim() || 'AI 视频创作';
    return {
      id: makeId(),
      title: scenario + ' · ' + (tools[0] || '未识别工具'),
      prompt: document.getElementById('f-prompt').value.trim(),
      promptIsInferred: document.getElementById('prompt-badge').textContent === '反推',
      tools: tools,
      workflow: workflow,
      scenario: scenario,
      author: document.getElementById('f-author').value.trim(),
      sourceUrl: document.getElementById('f-source').value.trim(),
      createdAt: new Date().toISOString().slice(0, 10)
    };
  }

  function updateModeHint() {
    var s = loadSettings();
    document.getElementById('extract-mode').textContent =
      s.key ? '已填 Key：提炼走 LLM，失败回落规则' : '未填 Key：规则提炼（设置里可填自己的 Key 走 LLM）';
  }

  document.addEventListener('DOMContentLoaded', function () {
    cards = seedIfNeeded();

    // 设置
    var s = loadSettings();
    document.getElementById('set-endpoint').value = s.endpoint || '';
    document.getElementById('set-model').value = s.model || '';
    document.getElementById('set-key').value = s.key || '';
    updateModeHint();
    document.getElementById('btn-save-settings').addEventListener('click', function () {
      saveSettings({
        endpoint: document.getElementById('set-endpoint').value.trim() || 'https://api.openai.com/v1',
        model: document.getElementById('set-model').value.trim() || 'gpt-4o-mini',
        key: document.getElementById('set-key').value.trim()
      });
      document.getElementById('settings-status').textContent = '已保存（只存在本机浏览器）。';
      updateModeHint();
    });

    // 示例帖子
    document.getElementById('btn-sample').addEventListener('click', function () {
      document.getElementById('post-input').value =
        'Ada is now real; she admires Claudia (@anabology) and is looking to carve out a place for herself.\n\n' +
        'Music video produced under the supervision of my dedicated Grok @bot:\n' +
        '- 257 images generated\n' +
        '- 169 video takes (66 animated with MiniMax H3)\n' +
        '- 2 Suno songs\n' +
        '- 920M+ tokens of AI production work\n\n' +
        'https://x.com/dvorahfr/status/2127779502851870937';
      document.getElementById('post-input').focus();
    });

    // 提炼
    document.getElementById('btn-extract').addEventListener('click', function () {
      var text = document.getElementById('post-input').value.trim();
      var status = document.getElementById('extract-status');
      if (!text) { status.textContent = '先粘贴一条帖子。'; return; }
      var settings = loadSettings();
      if (settings.key) {
        status.textContent = '正在用 LLM 提炼……';
        extractWithLLM(text, settings).then(function (r) {
          status.textContent = 'LLM 提炼完成，改对了再保存。';
          fillResultForm(r);
        }).catch(function (err) {
          status.textContent = 'LLM 提炼失败（' + err.message + '），已回落到规则提炼。';
          fillResultForm(extractPost(text));
        });
      } else {
        status.textContent = '规则提炼完成，改对了再保存。';
        fillResultForm(extractPost(text));
      }
    });

    // 保存 / 丢弃
    document.getElementById('result-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var card = readResultForm();
      if (!card.prompt) { alert('提示词不能为空。'); return; }
      cards.unshift(card);
      saveCards(cards);
      document.getElementById('result-panel').classList.add('hidden');
      document.getElementById('post-input').value = '';
      document.getElementById('extract-status').textContent = '已保存到卡片库。';
      refreshToolFilter(); renderCards();
    });
    document.getElementById('btn-discard').addEventListener('click', function () {
      document.getElementById('result-panel').classList.add('hidden');
      currentResult = null;
    });

    // 搜索 / 筛选
    document.getElementById('search').addEventListener('input', renderCards);
    document.getElementById('filter-tool').addEventListener('change', renderCards);

    // 导出 / 导入
    document.getElementById('btn-export-json').addEventListener('click', function () {
      download('promptlens-cards.json', JSON.stringify(cards, null, 2));
    });
    document.getElementById('btn-import-json').addEventListener('click', function () {
      document.getElementById('import-file').click();
    });
    document.getElementById('import-file').addEventListener('change', function (e) {
      var f = e.target.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var imported = JSON.parse(reader.result);
          if (!Array.isArray(imported)) throw new Error('不是卡片数组');
          var ok = imported.filter(function (c) { return c && c.prompt && c.title; });
          ok.forEach(function (c) { if (!c.id) c.id = makeId(); });
          cards = ok.concat(cards);
          saveCards(cards);
          refreshToolFilter(); renderCards();
          alert('导入 ' + ok.length + ' 张卡。');
        } catch (err) { alert('导入失败：' + err.message); }
        e.target.value = '';
      };
      reader.readAsText(f);
    });

    refreshToolFilter();
    renderCards();
  });
}

/* ---------- Node 测试导出 ---------- */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    extractPost: extractPost,
    detectTools: detectTools,
    extractExplicitPrompt: extractExplicitPrompt,
    extractWorkflow: extractWorkflow,
    inferScenario: inferScenario,
    extractSource: extractSource,
    inferPromptTemplate: inferPromptTemplate,
    cardToMarkdown: cardToMarkdown,
    SEED_CARDS: SEED_CARDS,
    loadCards: loadCards,
    saveCards: saveCards,
    seedIfNeeded: seedIfNeeded,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    copyText: copyTextRef
  };
}

})();
