import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';
const execAsync = promisify(exec);
const pythonPath = process.env.PYTHON || 'python';
const currentDir = __dirname;

// 解析占位脚本名对应的路径：环境变量目录 > 包内相对位置 > 同级 via54Crawler/scripts，失败时抛错
const getScriptPath = (scriptName: string): string => {
  const envDir = process.env.VIA54_CRAWLER_SCRIPTS_DIR;
  if (envDir) {
    const envScript = path.join(envDir, scriptName);
    if (!fs.existsSync(envScript)) {
      throw new Error(`VIA54_CRAWLER_SCRIPTS_DIR 指向的目录下不存在 ${scriptName}: ${envScript}`);
    }
    return `"${envScript}"`;
  }
  const projectsDir = process.env.VIA54_PROJECTS_DIR || path.resolve(currentDir, '..', '..', '..');
  const candidates = [
    path.join(currentDir, '..', 'src', scriptName),
    path.join(projectsDir, 'via54Crawler', 'scripts', scriptName),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return `"${candidate}"`;
    }
  }
  throw new Error(
    `未找到 ${scriptName}，已尝试: ${candidates.join(' | ')}。` +
      '请设置环境变量 VIA54_CRAWLER_SCRIPTS_DIR 指向包含该脚本的目录，或设置 VIA54_PROJECTS_DIR 指向包含 via54Crawler 的目录。'
  );
};

const server = new Server(
  {
    name: 'via54-medfeed-mcp',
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
        name: 'medfeed_pull_policies',
        description: '使用医学整理工具搜索引擎分级加权捕获集采/医保/价格政策并归档为 OKF 格式',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      {
        name: 'medfeed_pull_guidelines',
        description: '使用医学整理工具抓取最新文献与诊疗指南并归档为 OKF 格式',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    if (name === 'medfeed_pull_policies') {
      const cmd = `"${pythonPath}" ${getScriptPath('pull_pricing_policies.py')} --enable-proxy-pool --archive-okf`;
      const { stdout } = await execAsync(cmd);
      return {
        content: [{ type: 'text', text: stdout }],
      };
    }

    if (name === 'medfeed_pull_guidelines') {
      const cmd = `"${pythonPath}" ${getScriptPath('pull_medical_guidelines.py')} --enable-proxy-pool --archive-okf`;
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

// 配置自愈
function checkReadiness() {
  const pkgConfigPath = path.join(currentDir, '..', 'config', 'proxy.yaml');
  const pkgDefaultConfig = path.join(currentDir, '..', 'config', 'config.default.yaml');
  // 如果当前没有配置目录，建立它
  const configDir = path.dirname(pkgConfigPath);
  if (!fs.existsSync(configDir)) {
    fs.mkdirSync(configDir, { recursive: true });
  }
  if (!fs.existsSync(pkgConfigPath) && fs.existsSync(pkgDefaultConfig)) {
    try {
      fs.copyFileSync(pkgDefaultConfig, pkgConfigPath);
      console.error('[via54-medfeed-mcp] 成功就地复制自愈配置文件 proxy.yaml');
    } catch (e) {
      console.error('[via54-medfeed-mcp] 复制默认配置文件失败:', e);
    }
  }
}

async function main() {
  checkReadiness();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[via54-medfeed-mcp] Server running on stdio');
}

main().catch((err) => {
  console.error('[via54-medfeed-mcp] Startup error:', err);
  process.exit(1);
});
