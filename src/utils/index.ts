import { readFile, writeFile } from "fs/promises";
import path from "path";
import { User } from "../types/user.js";
import { confirm, input } from "@inquirer/prompts";
import {
  Prompt,
  PromptMessage,
  Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { Client } from "@modelcontextprotocol/sdk/client";

import { generateText, jsonSchema, ToolSet } from "ai";
import { createGoogleGenerativeAI, google } from "@ai-sdk/google";

const googleAI = createGoogleGenerativeAI({
  apiKey: process.env.GEMINI_API_KEY,
});

export async function createUser(user: Omit<User, "id">): Promise<string> {
  const dataPath = path.resolve(process.cwd(), "src", "data", "users.json");
  let users: User[] = [];
  try {
    const raw = await readFile(dataPath, "utf-8");
    users = (JSON.parse(raw) as User[]) || [];
  } catch (err: any) {
    if (err && err.code === "ENOENT") {
      users = [];
    } else {
      throw err;
    }
  }

  const id = String((Array.isArray(users) ? users.length : 0) + 1);
  users.push({ id, ...user });

  await writeFile(dataPath, JSON.stringify(users, null, 2), "utf-8");

  return id;
}

export const handleTool = async (mcp: Client, tool: Tool) => {
  const args: Record<string, any> = {};
  for (const [key, schema] of Object.entries(
    tool.inputSchema.properties ?? {},
  )) {
    args[key] = await input({
      message: `Enter value for ${key} (${(schema as { type: string })?.type}):`,
    });
  }
  const result = await mcp.callTool(tool, args);
  console.log("Tool result:", (result.content as [{ text: string }])[0].text);
  return result;
};

export async function handleResource(mcp: Client, uri: string) {
  let finalUri = uri;
  const paramMatches = uri.match(/{([^}]+)}/g);

  if (paramMatches != null) {
    for (const paramMatch of paramMatches) {
      const paramName = paramMatch.replace("{", "").replace("}", "");
      const paramValue = await input({
        message: `Enter value for ${paramName}:`,
      });
      finalUri = finalUri.replace(paramMatch, paramValue);
    }
  }

  const res = await mcp.readResource({
    uri: finalUri,
  });

  console.log(
    JSON.stringify(JSON.parse(res.contents[0].text as string), null, 2),
  );
}

export async function handlePrompt(mcp: Client, prompt: Prompt) {
  const args: Record<string, string> = {};
  for (const arg of prompt.arguments ?? []) {
    args[arg.name] = await input({
      message: `Enter value for ${arg.name}:`,
    });
  }

  const response = await mcp.getPrompt({
    name: prompt.name,
    arguments: args,
  });

  for (const message of response.messages) {
    console.log(await handleServerMessagePrompt(message));
  }
}

export async function handleServerMessagePrompt(message: PromptMessage) {
  if (message.content.type !== "text") return;

  console.log(message.content.text);
  const run = await confirm({
    message: "Would you like to run the above prompt",
    default: true,
  });

  if (!run) return;

  const { text } = await generateText({
    model: googleAI("gemini-3.1-flash-lite-preview"),
    prompt: message.content.text,
  });

  return text;
}

export async function handleQuery(mcp: Client, tools: Tool[]) {
  const query = await input({ message: "Enter your query" });

  const { text, toolResults } = await generateText({
    model: googleAI("gemini-2.0-flash"),
    prompt: query,
    tools: tools.reduce(
      (obj, tool) => ({
        ...obj,
        [tool.name]: {
          description: tool.description,
          parameters: jsonSchema(tool.inputSchema),
          execute: async (args: Record<string, any>) => {
            return await mcp.callTool({
              name: tool.name,
              arguments: args,
            });
          },
        },
      }),
      {} as ToolSet extends Record<string, { description: string; parameters: any; execute: (args: Record<string, any>) => Promise<any> }>,
    ),
  });

  console.log(
    text || toolResults[0]?.result?.content[0]?.text || "No text generated.",
  );
}
