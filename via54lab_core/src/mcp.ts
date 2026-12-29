/**
 * mcp.ts
 * 
 * [CN] via54Plugin 统一 MCP 协议服务端程序。
 * [EN] Unified Model Context Protocol (MCP) server for via54Plugin.
 * 
 * 提供 Stdio 传输通道，暴露 crawler_scrape, medit_ask, design_layout 等核心工具给客户端。
 * Provides Stdio transport, exposing crawler_scrape, medit_ask, design_layout tools to AI clients.
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { exec, execFile } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

// via54 各仓库的共同父目录标记：命中其一即认为是 projects 根目录
const PROJECT_MARKERS = ['via54algo', 'via54Crawler'];

// 解析 projects 根目录：环境变量 > 从当前文件位置逐级上溯探测 > 明确报错
const getProjectsDir = (): string => {
  if (process.env.VIA54_PROJECTS_ROOT) {
    return process.env.VIA54_PROJECTS_ROOT;
  }
  if (process.env.VIA54_PROJECTS_DIR) {
    return process.env.VIA54_PROJECTS_DIR;
  }
  const tried: string[] = [];
  let current = path.resolve(__dirname);
  for (let level = 0; level < 8; level += 1) {
    tried.push(current);
    if (PROJECT_MARKERS.some((marker) => fs.existsSync(path.join(current, marker)))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  throw new Error(
    '未找到 via54 projects 根目录（需包含 via54algo 或 via54Crawler 子目录）。' +
      `已从 ${__dirname} 逐级上溯探测: ${tried.join(' | ')}。` +
      '请设置环境变量 VIA54_PROJECTS_ROOT 指向该目录后重试。'
  );
};
const getAlgoRoot = (): string => path.join(getProjectsDir(), 'via54algo');

const getPythonPath = () => {
  if (process.env.PYTHON) {
    return process.env.PYTHON;
  }
  try {
    const sciForgePy = path.join(getProjectsDir(), 'via54SciForge', '.venv', 'Scripts', 'python.exe');
    if (fs.existsSync(sciForgePy)) {
      return sciForgePy;
    }
  } catch {
    // projects 根目录无法定位时不阻断启动，回退到 PATH 中的 python
  }
  return 'python';
};
const pythonPath = getPythonPath();

async function runAlgoCli(cliArgs: string[]): Promise<string> {
  const algoRoot = getAlgoRoot();
  const scriptPath = path.join(algoRoot, 'algorithm', 'cli', '__main__.py');
  const existingPyPath = process.env.PYTHONPATH || '';
  const pythonPathEnv = existingPyPath
    ? `${algoRoot}${path.delimiter}${existingPyPath}`
    : algoRoot;
  const { stdout } = await execFileAsync(pythonPath, [scriptPath, ...cliArgs], {
    cwd: algoRoot,
    env: {
      ...process.env,
      PYTHONPATH: pythonPathEnv,
    },
  });
  return stdout;
}

const server = new Server(
  {
    name: 'via54-plugin-mcp',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'crawler_scrape',
        description: '使用 via54Crawler 爬取网页，支持防检测与 Playwright 自动化渲染',
        inputSchema: {
          type: 'object',
          properties: {
            url: { type: 'string', description: '需要爬取的网页 URL' },
          },
          required: ['url'],
        },
      },
      {
        name: 'medit_ask',
        description: '使用 via54Medit 多源循证语义路由器进行医学文献并发检索并汇总回答',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: '医学临床提问或检索关键词' },
          },
          required: ['query'],
        },
      },
      {
        name: 'design_layout',
        description: '使用 via54Design 生成 Bento 格子或设计规范模板的 Prompt',
        inputSchema: {
          type: 'object',
          properties: {
            theme: { type: 'string', description: '设计主题，如 cinematic-epic, fluent-blue' },
          },
          required: ['theme'],
        },
      },
      {
        name: 'algo_llm_list',
        description: '使用 via54algo 列出所有已注册的 LLM 提供商 (20+ 渠道与 Fallback 状态)',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      {
        name: 'algo_llm_use',
        description: '使用 via54algo 热切换全局默认的大模型服务商与模型',
        inputSchema: {
          type: 'object',
          properties: {
            provider: { type: 'string', description: '提供商，如 openai, anthropic, minimax' },
            model: { type: 'string', description: '具体的模型，如 gpt-5, claude-sonnet-4.5' },
          },
          required: ['provider', 'model'],
        },
      },
      {
        name: 'algo_llm_test',
        description: '使用 via54algo 对指定大模型提供商的 RPC 链路进行探活测试',
        inputSchema: {
          type: 'object',
          properties: {
            provider: { type: 'string', description: '提供商，如 sensenova, openai' },
          },
          required: ['provider'],
        },
      },
      {
        name: 'larkgroups_sync',
        description: '使用 via54Larkgroups 同步过去 24 小时的飞书群组与聊天消息至本地 SQLite',
        inputSchema: {
          type: 'object',
          properties: {
            includeAttachments: { type: 'boolean', description: '是否下载附件、图片与文件' },
          },
        },
      },
      {
        name: 'larkgroups_archive',
        description: '使用 via54Larkgroups 将指定或今日日期的飞书群组消息归档导出为本地 Markdown',
        inputSchema: {
          type: 'object',
          properties: {
            date: { type: 'string', description: '归档的目标日期，格式为 YYYY-MM-DD' },
          },
        },
      },
      {
        name: 'larkgroups_search',
        description: '使用 via54Larkgroups 在已归档的飞书聊天 Markdown 数据库中模糊搜索关键字',
        inputSchema: {
          type: 'object',
          properties: {
            keyword: { type: 'string', description: '需要检索的字句或关键词' },
          },
          required: ['keyword'],
        },
      },
      {
        name: 'report_fill',
        description: '使用 via54Report 提取原始数据并填写销售报表模板，自动进行数据校对',
        inputSchema: {
          type: 'object',
          properties: {
            source: { type: 'string', description: '本地数据源文件路径 (Excel, CSV, 图片, PDF)' },
            template: { type: 'string', description: '销售报表目标模板路径' },
            output: { type: 'string', description: '输出报表保存路径' },
          },
          required: ['source', 'template', 'output'],
        },
      },
      {
        name: 'report_verify',
        description: '使用 via54Report 对销售报表的数据进行独立、深入与全方位的逻辑校对',
        inputSchema: {
          type: 'object',
          properties: {
            file: { type: 'string', description: '待校对的销售报表文件路径' },
          },
          required: ['file'],
        },
      },
      {
        name: 'crawler_pull_policies',
        description: '使用 via54Crawler 搜索引擎分级加权捕获最新的集采、医保、限价政策并暂存',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      {
        name: 'crawler_pull_guidelines',
        description: '使用 via54Crawler 捕获最新的医学诊疗指南与文献并暂存',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      {
        name: 'medit_medplan_market_analysis',
        description: '使用 via54Medit 针对特定医学策划项目进行基于 PESTEL 模型的市场环境与未满足需求分析',
        inputSchema: {
          type: 'object',
          properties: {
            project: { type: 'string', description: '医学策略项目名称' },
          },
          required: ['project'],
        },
      },
      {
        name: 'medit_medplan_strategy_analysis',
        description: '使用 via54Medit 针对特定医学策划项目进行基于 SWOT 模型的准入与推广策略分析',
        inputSchema: {
          type: 'object',
          properties: {
            project: { type: 'string', description: '医学策略项目名称' },
          },
          required: ['project'],
        },
      },
      {
        name: 'medit_medplan_marketing_analysis',
        description: '使用 via54Medit 针对特定医学策划项目进行基于 4P 模型的学术营销策划，支持结合案例库',
        inputSchema: {
          type: 'object',
          properties: {
            project: { type: 'string', description: '医学策略项目名称' },
            casesDb: { type: 'string', description: '（可选）营销案例库目录路径，如 via54ADIdeahub' },
          },
          required: ['project'],
        },
      },
      {
        name: 'parse_wechat_article',
        description: '解析微信公众号文章，提取标题、作者、公众号、发布时间及 Markdown 格式正文',
        inputSchema: {
          type: 'object',
          properties: {
            url: { type: 'string', description: '微信公众号文章 URL' },
          },
          required: ['url'],
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    if (name === 'crawler_scrape') {
      const url = args?.url as string;
      const scriptPath = path.join(getProjectsDir(), 'via54Crawler', 'scripts', 'scrape.py');
      const cmd = `"${pythonPath}" "${scriptPath}" "${url}"`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'medit_ask') {
      const query = args?.query as string;
      const binPath = path.join(getProjectsDir(), 'via54Medit', 'medit.exe');
      const cmd = `"${binPath}" ask "${query}" --json`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'design_layout') {
      const theme = args?.theme as string;
      const binPath = path.join(getProjectsDir(), 'via54Design', 'via54.exe');
      const cmd = `"${binPath}" prompt --scene "${theme}"`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    // --- algo 插件能力组 ---
    if (name === 'algo_llm_list') {
      const stdout = await runAlgoCli(['llm', 'list']);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'algo_llm_use') {
      const provider = args?.provider as string;
      const model = args?.model as string;
      const stdout = await runAlgoCli(['llm', 'use', provider, model]);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'algo_llm_test') {
      const provider = args?.provider as string;
      const stdout = await runAlgoCli(['llm', 'test', provider]);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    // --- larkgroups 插件能力组 ---
    if (name === 'larkgroups_sync') {
      const includeAttachments = !!args?.includeAttachments;
      const attachFlag = includeAttachments ? ' --include-attachments' : '';
      const scriptPath = path.join(getProjectsDir(), 'via54Larkgroups', 'src', 'via54_larkgroups', '__main__.py');
      // 使用 -y 参数实现静默，防交互拦截
      const cmd = `"${pythonPath}" "${scriptPath}" sync${attachFlag} -y`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'larkgroups_archive') {
      const date = args?.date as string;
      const dateFlag = date ? ` --date "${date}"` : '';
      const scriptPath = path.join(getProjectsDir(), 'via54Larkgroups', 'src', 'via54_larkgroups', '__main__.py');
      const cmd = `"${pythonPath}" "${scriptPath}" archive${dateFlag}`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'larkgroups_search') {
      const keyword = args?.keyword as string;
      const scriptPath = path.join(getProjectsDir(), 'via54Larkgroups', 'src', 'via54_larkgroups', '__main__.py');
      const cmd = `"${pythonPath}" "${scriptPath}" search --keyword "${keyword}"`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'report_fill') {
      const source = args?.source as string;
      const template = args?.template as string;
      const output = args?.output as string;
      const scriptPath = path.join(__dirname, '..', '..', 'via54lab_report', 'src', 'main.py');
      const cmd = `"${pythonPath}" "${scriptPath}" fill --source "${source}" --template "${template}" --output "${output}"`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'report_verify') {
      const file = args?.file as string;
      const scriptPath = path.join(__dirname, '..', '..', 'via54lab_report', 'src', 'main.py');
      const cmd = `"${pythonPath}" "${scriptPath}" verify --file "${file}"`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'crawler_pull_policies') {
      const scriptPath = path.join(getProjectsDir(), 'via54Crawler', 'scripts', 'pull_pricing_policies.py');
      const fs = require('fs');
      if (!fs.existsSync(scriptPath)) {
        return { content: [{ type: 'text', text: `via54Crawler 未在本地克隆: ${scriptPath}` }], isError: true };
      }
      const cmd = `"${pythonPath}" "${scriptPath}"`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'crawler_pull_guidelines') {
      const scriptPath = path.join(getProjectsDir(), 'via54Crawler', 'scripts', 'pull_medical_guidelines.py');
      const fs = require('fs');
      if (!fs.existsSync(scriptPath)) {
        return { content: [{ type: 'text', text: `via54Crawler 未在本地克隆: ${scriptPath}` }], isError: true };
      }
      const cmd = `"${pythonPath}" "${scriptPath}"`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'medit_medplan_market_analysis') {
      const project = args?.project as string;
      const binPath = path.join(getProjectsDir(), 'via54Medit', 'medit.exe');
      const cmd = `"${binPath}" medplan market-analysis "${project}"`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'medit_medplan_strategy_analysis') {
      const project = args?.project as string;
      const binPath = path.join(getProjectsDir(), 'via54Medit', 'medit.exe');
      const cmd = `"${binPath}" medplan strategy-analysis "${project}"`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'medit_medplan_marketing_analysis') {
      const project = args?.project as string;
      const casesDb = args?.casesDb as string;
      const dbFlag = casesDb ? ` --cases-db "${casesDb}"` : '';
      const binPath = path.join(getProjectsDir(), 'via54Medit', 'medit.exe');
      const cmd = `"${binPath}" medplan marketing-analysis "${project}"${dbFlag}`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'parse_wechat_article') {
      const url = args?.url as string;
      const path = require('path');
      const cliPath = path.join(__dirname, '..', '..', 'via54lab_wechat', 'dist', 'cli', 'index.js');
      const cmd = `node "${cliPath}" "${url}" --json`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    throw new Error(`未知工具: ${name}`);
  } catch (error: any) {
    return {
      content: [{ type: 'text', text: `调用失败: ${error.message}` }],
      isError: true,
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[via54-plugin-mcp] Server running on stdio');
}

main().catch((err) => {
  console.error('[via54-plugin-mcp] Startup error:', err);
  process.exit(1);
});
