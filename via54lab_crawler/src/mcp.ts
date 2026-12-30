import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { execFile } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';
const execFileAsync = promisify(execFile);
const pythonPath = process.env.PYTHON || 'python';
const currentDir = __dirname;

function assertHttpUrl(raw: string): string {
  const parsed = new URL(raw);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`仅允许 http/https URL，拒绝协议: ${parsed.protocol}`);
  }
  return parsed.toString();
}

// 解析 scrape.py：环境变量 > 包内相对位置 > 同级 via54Crawler 仓库，全部失败时抛出可读错误
const getScriptPath = (): string => {
  const envScript = process.env.VIA54_CRAWLER_SCRAPE_SCRIPT;
  if (envScript) {
    if (!fs.existsSync(envScript)) {
      throw new Error(`VIA54_CRAWLER_SCRAPE_SCRIPT 指向的文件不存在: ${envScript}`);
    }
    return envScript;
  }
  const projectsDir = process.env.VIA54_PROJECTS_DIR || path.resolve(currentDir, '..', '..', '..');
  const candidates = [
    path.join(currentDir, '..', 'src', 'scrape.py'),
    path.join(projectsDir, 'via54Crawler', 'scripts', 'scrape.py'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `未找到 scrape.py，已尝试: ${candidates.join(' | ')}。` +
      '请设置环境变量 VIA54_CRAWLER_SCRAPE_SCRIPT 指向 scrape.py，或设置 VIA54_PROJECTS_DIR 指向包含 via54Crawler 的目录。'
  );
};

const server = new Server(
  {
    name: 'via54-crawler-mcp',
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
        description: '使用 via54Crawler 通用爬虫解析与抓取网页内容，支持防检测渲染',
        inputSchema: {
          type: 'object',
          properties: {
            url: { type: 'string', description: '需要抓取的网页 URL' },
            stealth: { type: 'boolean', description: '是否启用反指纹隐藏自动化特征 (默认 true)' },
            clean: { type: 'boolean', description: '是否启用 AI 内容清洗并输出纯净 Markdown (默认 true)' },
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
      const url = assertHttpUrl(args?.url as string);
      const cliArgs = [getScriptPath(), url];
      if (args?.stealth !== false) cliArgs.push('--stealth');
      if (args?.clean !== false) cliArgs.push('--clean-markdown');
      const { stdout } = await execFileAsync(pythonPath, cliArgs);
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
  console.error('[via54-crawler-mcp] Server running on stdio');
}

main().catch((err) => {
  console.error('[via54-crawler-mcp] Startup error:', err);
  process.exit(1);
});
