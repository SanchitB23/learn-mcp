import "dotenv/config";
import { select } from "@inquirer/prompts";
import { Client } from "@modelcontextprotocol/sdk/client";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  handleTool,
  handleResource,
  handlePrompt,
  handleQuery,
  handleServerMessagePrompt,
} from "./utils/index.js";
import {
  CreateMessageRequestSchema,
  PromptMessage,
} from "@modelcontextprotocol/sdk/types.js";

const mcp = new Client(
  {
    name: "My MCP Client",
    version: "1.0.0",
  },
  {
    capabilities: {
      sampling: {},
    },
  },
);

const transport = new StdioClientTransport({
  command: "node",
  args: ["build/server.js"],
  stderr: "ignore",
});

async function main() {
  await mcp.connect(transport);
  console.log("Connected to MCP server");
  const [{ tools }, { prompts }, { resources }, { resourceTemplates }] =
    await Promise.all([
      mcp.listTools(),
      mcp.listPrompts(),
      mcp.listResources(),
      mcp.listResourceTemplates(),
    ]);

  mcp.setRequestHandler(CreateMessageRequestSchema, async (request) => {
    const texts: string[] = [];
    for (const message of request.params.messages) {
      const text = await handleServerMessagePrompt(message as PromptMessage);
      if (text != null) texts.push(text);
    }

    return {
      role: "user",
      model: "gemini-2.0-flash",
      stopReason: "endTurn",
      content: {
        type: "text",
        text: texts.join("\n"),
      },
    };
  });

  while (true) {
    const input = await select({
      message: "Enter a command (or 'exit' to quit):",
      choices: ["Query", "Tools", "Prompts", "Resources", "Exit"],
    });
    switch (input) {
      case "Query":
        await handleQuery(mcp, tools);
        break;
      case "Tools":
        console.log("Available tools:", tools);
        const selectedTool = await select({
          message: "Select a tool to execute:",
          choices: tools.map((tool) => ({
            name: tool?.annotations?.title || tool.name,
            value: tool,
            description: tool.description,
          })),
        });
        console.log("Selected tool:", selectedTool);
        const tool = tools.find((t) => t.name === selectedTool.name);
        if (!tool) console.error("Tool not found:", selectedTool.name);
        const result = await handleTool(mcp, selectedTool);
        console.log("Tool execution result:", result);

        break;
      case "Prompts":
        const promptName = await select({
          message: "Select a prompt",
          choices: prompts.map((prompt) => ({
            name: prompt.name,
            value: prompt.name,
            description: prompt.description,
          })),
        });
        const prompt = prompts.find((p) => p.name === promptName);
        if (prompt == null) {
          console.error("Prompt not found.");
        } else {
          await handlePrompt(mcp, prompt);
        }
        break;
      case "Resources":
        const resourceUri = await select({
          message: "Select a resource",
          choices: [
            ...resources.map((resource) => ({
              name: resource.name,
              value: resource.uri,
              description: resource.description,
            })),
            ...resourceTemplates.map((template) => ({
              name: template.name,
              value: template.uriTemplate,
              description: template.description,
            })),
          ],
        });
        const uri =
          resources.find((r) => r.uri === resourceUri)?.uri ??
          resourceTemplates.find((r) => r.uriTemplate === resourceUri)
            ?.uriTemplate;
        if (uri == null) {
          console.error("Resource not found.");
        } else {
          await handleResource(mcp, uri);
        }
        break;
      case "Exit":
        console.log("Exiting...");
        return;
    }
  }
}

main().catch((error) => {
  console.error("Error:", error);
});
