import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { withDemoDb } from './mysql.mjs';
import { answerQuestion, executeRoute } from './queries.mjs';
import { qwenRouter, readRoute, validateRoute } from './routes.mjs';

const help = `用法
  node src/cli.mjs --sample 85
  node src/cli.mjs --route '{"tool":"list_review_queue","args":{"category":"校园学习","tier":"优先"}}'
  node src/cli.mjs "85 号视频为什么入选？"
  node src/cli.mjs --chat

--sample 和 --route 可直接查询 MySQL。自然语言与 --chat 使用已配置的 Qwen-Flash。
加 --json 可输出工具、状态、答案和查询行。`;

function print(result, json) {
  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  console.log(result.answer);
  if (result.route) console.log('查询依据', result.route.tool, JSON.stringify(result.route.args));
  console.log('数据范围', result.scope);
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      sample: { type: 'string' },
      route: { type: 'string' },
      chat: { type: 'boolean' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const question = positionals.join(' ').trim();
  const modes = [values.sample !== undefined, values.route !== undefined, values.chat, question]
    .filter(Boolean).length;
  if (values.help || modes === 0) {
    console.log(help);
    return;
  }
  if (modes > 1 || (values.chat && values.json)) throw new Error('请选择一种查询模式');

  const directRoute = values.sample !== undefined
    ? validateRoute({ tool: 'explain_video', args: { sampleNo: Number(values.sample) } })
    : values.route !== undefined ? readRoute(values.route) : null;
  const router = directRoute ? null : qwenRouter();
  await withDemoDb(async (query) => {
    if (values.chat) {
      const input = createInterface({ input: process.stdin, output: process.stdout, prompt: '问题> ' });
      input.on('SIGINT', () => input.close());
      input.prompt();
      try {
        for await (const line of input) {
          const text = line.trim();
          if (text === '退出' || text === 'exit') break;
          if (text) print(await answerQuestion(text, router, query), false);
          input.prompt();
        }
      } finally {
        input.close();
      }
      return;
    }

    const result = directRoute ? await executeRoute(directRoute, query)
      : await answerQuestion(question, router, query);
    print(result, values.json);
    if (['model_error', 'model_timeout', 'invalid_route'].includes(result.status)) process.exitCode = 1;
  });
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
