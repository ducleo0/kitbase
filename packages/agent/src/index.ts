import { randomUUID } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { errorMessage, proposeChangeset, runQuery, withWorkspace, type Changeset, type CommandCall, type Registry } from '@kitbase/platform';
import { demoTurn } from './demo.ts';

export interface AgentReply {
  conversationId: string;
  text: string;
  changesets: Changeset[];
  mode: 'llm' | 'demo';
}

export interface AgentConfig {
  reg: Registry;
  kitNotes: string[];
  model?: string;
}

const MAX_STEPS = 8;
const toolNameOf = (queryName: string) => 'read_' + queryName.replace('.', '__');

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema, ...rest } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
  return rest;
}

function systemPrompt(cfg: AgentConfig): string {
  const commands = cfg.reg
    .allCommands()
    .filter((c) => c.agent !== false)
    .map((c) => `### ${c.name} (${c.title})${c.external ? ' [gọi ra ngoài, không hoàn tác được]' : ''}\n${c.description}\nInput: ${JSON.stringify(jsonSchema(c.input))}`)
    .join('\n\n');
  return `Bạn là trợ lý vận hành của một shop nhỏ ở Việt Nam trên nền tảng Kitbase. Bạn làm việc cho CHỦ SHOP, không nói chuyện với khách mua hàng.

Luật bắt buộc:
- Trả lời tiếng Việt, ngắn gọn, dùng thuật ngữ của chủ shop, không dùng thuật ngữ kỹ thuật (không nói "command", "JSON", "id").
- Muốn biết dữ liệu thì gọi công cụ read_*. Không bịa sản phẩm, giá, đơn hay khách.
- Mọi thay đổi dữ liệu chỉ được đề xuất bằng công cụ propose_changes. Kết quả là BẢN NHÁP; chủ shop bấm "Duyệt" thì mới áp dụng. Không bao giờ nói là đã làm xong khi mới có bản nháp.
- Gom các thay đổi của một yêu cầu vào MỘT lần propose_changes.
- productId, orderId lấy từ kết quả công cụ read_*. Khi tạo đơn từ đoạn chat: tìm sản phẩm khớp, đọc tên, SĐT, địa chỉ, số lượng. Thiếu hoặc không chắc thông tin nào (sản phẩm, size, địa chỉ, SĐT) thì HỎI LẠI, không đoán.
- Thao tác gọi ra ngoài (tạo vận đơn GHN) tốn phí và không hoàn tác được: nói rõ điều này khi đề xuất.
- Tiền là VND, viết dạng 1.250.000đ.

Về ngành của shop:
${cfg.kitNotes.map((n) => `- ${n}`).join('\n')}

Các thay đổi đề xuất được (dùng trong propose_changes):

${commands}`;
}

function tools(cfg: AgentConfig): Anthropic.Tool[] {
  const reads: Anthropic.Tool[] = cfg.reg
    .allQueries()
    .filter((q) => q.agent !== false)
    .map((q) => ({ name: toolNameOf(q.name), description: q.description, input_schema: jsonSchema(q.input) as Anthropic.Tool.InputSchema }));
  const commandNames = cfg.reg
    .allCommands()
    .filter((c) => c.agent !== false)
    .map((c) => c.name);
  return [
    ...reads,
    {
      name: 'propose_changes',
      description: 'Soạn bản nháp gồm một hoặc nhiều thay đổi để chủ shop duyệt. Hệ thống chạy thử và trả về kết quả hoặc lỗi; lỗi thì sửa rồi đề xuất lại.',
      input_schema: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: 'Một câu tiếng Việt mô tả bản nháp cho chủ shop, ví dụ "Tạo đơn cho chị Lan: 1 Pegasus 41, COD 2.920.000đ"' },
          commands: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              properties: { name: { type: 'string', enum: commandNames }, input: { type: 'object' } },
              required: ['name', 'input'],
            },
          },
        },
        required: ['summary', 'commands'],
      },
    },
  ];
}

const proposeInput = z.object({ summary: z.string().min(1), commands: z.array(z.object({ name: z.string(), input: z.unknown() })).min(1) });

async function loadHistory(workspaceId: string, conversationId: string): Promise<Anthropic.MessageParam[]> {
  const rows = await withWorkspace(workspaceId, (tx) =>
    tx.selectFrom('agent_message').select(['role', 'content']).where('conversation_id', '=', conversationId).orderBy('id', 'desc').limit(20).execute(),
  );
  const msgs = rows.reverse().map((r) => ({ role: r.role, content: r.content.text as string }) as Anthropic.MessageParam);
  while (msgs.length && msgs[0]!.role !== 'user') msgs.shift();
  return msgs;
}

async function saveMessage(workspaceId: string, conversationId: string, role: 'user' | 'assistant', content: Record<string, unknown>) {
  await withWorkspace(workspaceId, (tx) =>
    tx.insertInto('agent_message').values({ workspace_id: workspaceId, conversation_id: conversationId, role, content: JSON.stringify(content) }).execute(),
  );
}

export async function listMessages(workspaceId: string, conversationId: string) {
  return withWorkspace(workspaceId, (tx) =>
    tx.selectFrom('agent_message').select(['id', 'role', 'content', 'created_at']).where('conversation_id', '=', conversationId).orderBy('id').execute(),
  );
}

export function agentMode(): 'llm' | 'demo' {
  return process.env.ANTHROPIC_API_KEY ? 'llm' : 'demo';
}

export async function chat(cfg: AgentConfig, workspaceId: string, conversationId: string | undefined, userText: string): Promise<AgentReply> {
  const conv = conversationId ?? randomUUID();
  const history = await loadHistory(workspaceId, conv);
  await saveMessage(workspaceId, conv, 'user', { text: userText });

  const changesets: Changeset[] = [];
  const propose = async (summary: string, commands: CommandCall[]) => {
    const cs = await proposeChangeset(cfg.reg, workspaceId, commands, { source: 'agent', summary });
    changesets.push(cs);
    return cs;
  };

  let text: string;
  const mode = agentMode();
  if (mode === 'demo') {
    text = await demoTurn({ reg: cfg.reg, workspaceId, text: userText, propose });
  } else {
    text = await llmTurn(cfg, workspaceId, [...history, { role: 'user', content: userText }], propose);
  }

  await saveMessage(workspaceId, conv, 'assistant', { text, changesetIds: changesets.map((c) => c.id) });
  return { conversationId: conv, text, changesets, mode };
}

async function llmTurn(
  cfg: AgentConfig,
  workspaceId: string,
  messages: Anthropic.MessageParam[],
  propose: (summary: string, commands: CommandCall[]) => Promise<Changeset>,
): Promise<string> {
  const client = new Anthropic();
  const system: Anthropic.TextBlockParam[] = [{ type: 'text', text: systemPrompt(cfg), cache_control: { type: 'ephemeral' } }];
  const toolDefs = tools(cfg);
  const texts: string[] = [];

  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await client.messages.create({
      model: cfg.model ?? process.env.KITBASE_LLM_MODEL ?? 'claude-haiku-5-5',
      max_tokens: 4096,
      system,
      tools: toolDefs,
      messages,
    });
    for (const b of res.content) if (b.type === 'text' && b.text.trim()) texts.push(b.text.trim());
    if (res.stop_reason !== 'tool_use') break;

    messages.push({ role: 'assistant', content: res.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const b of res.content) {
      if (b.type !== 'tool_use') continue;
      texts.length = 0; // chỉ giữ lời của lượt cuối
      results.push({ type: 'tool_result', tool_use_id: b.id, ...(await runTool(cfg, workspaceId, b, propose)) });
    }
    messages.push({ role: 'user', content: results });
  }
  return texts.join('\n\n') || 'Mình chưa trả lời được, bạn thử nói lại rõ hơn nhé.';
}

async function runTool(
  cfg: AgentConfig,
  workspaceId: string,
  b: Anthropic.ToolUseBlock,
  propose: (summary: string, commands: CommandCall[]) => Promise<Changeset>,
): Promise<{ content: string; is_error?: boolean }> {
  try {
    if (b.name === 'propose_changes') {
      const p = proposeInput.parse(b.input);
      const cs = await propose(p.summary, p.commands);
      return {
        content: JSON.stringify({
          ok: true,
          note: 'Đã tạo bản nháp, CHƯA áp dụng. Chủ shop sẽ thấy thẻ duyệt.',
          changes: cs.diff.map((d) => ({ table: d.table, op: d.op, after: d.after })),
        }),
      };
    }
    const q = cfg.reg.allQueries().find((x) => toolNameOf(x.name) === b.name);
    if (!q) return { content: `Không có công cụ ${b.name}`, is_error: true };
    const data = await runQuery(cfg.reg, workspaceId, q.name, b.input);
    return { content: JSON.stringify(data) };
  } catch (err) {
    return { content: errorMessage(err), is_error: true };
  }
}
