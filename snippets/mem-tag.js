// 内联标签 <mem> 的两个最小片段：流式剥离 + 回复结束后的解析。
// 不依赖任何库，Node 18+ 直接能跑：node snippets/mem-tag.js

// 1) 流式剥离：上游每来一小段文字就喂给 feed()，返回值是「可以放心发给用户」的部分。
//    标签可能被切在任意位置（"<m" 在这一段，"em title=" 在下一段），所以末尾像半个 "<mem" 的字要先扣住。
function createMemStripper() {
  const OPEN = '<mem', CLOSE = '</mem>';
  let pend = '', inMem = false, openRaw = '';
  function feed(chunk) {
    pend += chunk;
    let out = '';
    while (true) {
      if (inMem) {
        const j = pend.indexOf(CLOSE);
        if (j < 0) {
          // 一直等不到 </mem>：超过 4000 字就认定不是标签，原样放出去，免得把整段回复吞掉
          if (pend.length > 4000) { out += openRaw + pend; pend = ''; inMem = false; openRaw = ''; }
          break;
        }
        pend = pend.slice(j + CLOSE.length); inMem = false; openRaw = '';
        continue;
      }
      const i = pend.indexOf(OPEN);
      if (i >= 0) {
        const after = pend[i + OPEN.length];
        if (after === undefined) { out += pend.slice(0, i); pend = pend.slice(i); break; }          // "<mem" 后面还没来
        if (after !== '>' && !/\s/.test(after)) {                                                    // "<memory" 之类，不是我们的标签
          out += pend.slice(0, i + OPEN.length); pend = pend.slice(i + OPEN.length); continue;
        }
        const end = pend.indexOf('>', i + OPEN.length);
        if (end < 0) { out += pend.slice(0, i); pend = pend.slice(i); break; }                       // 开标签还没收尾
        out += pend.slice(0, i); openRaw = pend.slice(i, end + 1); pend = pend.slice(end + 1); inMem = true;
        continue;
      }
      let hold = 0;                                                                                  // 末尾是 "<" "<m" "<me" 就先扣住
      for (let k = Math.min(OPEN.length - 1, pend.length); k > 0; k--) {
        if (OPEN.startsWith(pend.slice(-k))) { hold = k; break; }
      }
      out += pend.slice(0, pend.length - hold); pend = pend.slice(pend.length - hold);
      break;
    }
    return out;
  }
  // 流结束时调一次：把还扣着的那几个字补发出去（卡在一个没收尾的 <mem> 里的不发）
  feed.end = () => { const rest = inMem ? '' : pend; pend = ''; return rest; };
  return feed;
}

// 2) 回复结束后，从完整原文里把标签解析出来。属性顺序无关、单双引号都认、允许不认识的属性。
function parseMemTags(fullText) {
  const visible = String(fullText).replace(/<think>[\s\S]*?<\/think>/g, '');   // 思考链里的不算
  const re = /<mem((?:\s[^>]*)?)>([\s\S]*?)<\/mem>/g;
  const attr = (blob, name) => {
    const m = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(blob || '');
    return m ? (m[1] ?? m[2] ?? m[3]) : '';
  };
  const out = [];
  let m;
  while ((m = re.exec(visible)) !== null) {
    const content = (m[2] || '').trim();
    if (!content || content.length > 400) continue;                            // 空的不要；太长的多半是整段原文漏进来了
    out.push({
      title: attr(m[1], 'title').trim(),
      tags: attr(m[1], 'tags').split(/[,，]/).map(s => s.trim()).filter(Boolean),
      arousal: attr(m[1], 'arousal'),
      until: attr(m[1], 'until'),
      content,
    });
  }
  return out;
}

module.exports = { createMemStripper, parseMemTags };

if (require.main === module) {
  const reply = '好呀，周五见。<mem title="周五洗牙" until="11-27">她周五下午三点去洗牙，预约了很久。</mem>到时候我提醒你。';
  // 模拟上游把回复切成三个字一段地吐出来
  const feed = createMemStripper();
  let shown = '';
  for (let i = 0; i < reply.length; i += 3) shown += feed(reply.slice(i, i + 3));
  shown += feed.end();
  console.log('用户看到：', shown);
  console.log('入库：', parseMemTags(reply));
}
