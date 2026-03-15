import * as mcp from "@modelcontextprotocol/sdk/server/mcp.js";
import * as stdio from "@modelcontextprotocol/sdk/server/stdio.js";
import * as z from "zod";
import { createUser } from "./utils/index.js";
import { User } from "./types/user.js";
import { text } from "node:stream/consumers";
import { CreateMessageResultSchema } from "@modelcontextprotocol/sdk/types.js";

const server = new mcp.McpServer(
  {
    name: "My MCP Server",
    version: "1.0.0",
  },
  {
    capabilities: {
      resources: {},
      tools: {},
      prompts: {},
    },
  },
);

server.registerTool(
  "create-user",
  {
    description: "Creates a new user with the given name and email.",
    inputSchema: z.object({
      name: z.string(),
      email: z.string(),
      address: z.string().optional(),
      phone: z.string().optional(),
    }),
    annotations: {
      title: "Create User",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  async (params) => {
    try {
      const id = await createUser(params);
      return {
        content: [
          {
            type: "text",
            text: `User created successfully with ID: ${id}`,
          },
        ],
      };
    } catch (error) {
      console.error(error);
      return {
        content: [
          {
            type: "text",
            text: "An error occurred while creating the user.",
          },
        ],
      };
    }
  },
);

server.registerTool(
  "create-random-user",
  {
    description: "Creates a new user with random details.",
    annotations: {
      title: "Create Random User",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  async () => {
    const res = await server.server.request(
      {
        method: "sampling/createMessage",
        params: {
          maxTokens: 1024,
          messages: [
            {
              role: "user",
              content: {
                type: "text",
                text: "Generate fake user data. The user should have a realistic name, email, address, and phone number. Return this data as a JSON object with no other text or formatter so it can be used with JSON.parse.",
              },
            },
          ],
        },
      },
      CreateMessageResultSchema,
    );

    if (res.content.type !== "text") {
      return {
        content: [
          {
            type: "text",
            text: "An error occurred while generating random user data.",
          },
        ],
      };
    }
    try { 
      const userData = JSON.parse(
        res.content.text
          .trim()
          .replace(/```json/g, "")
          .replace(/```/g, "")
          .trim(),
      );
      const id = await createUser(userData);
      return {
        content: [
          {
            type: "text",
            text: `Random user created successfully with ID: ${id}`,
          },
        ],
      };
    } catch (error) {
      console.error(error);
      return {
        content: [
          {
            type: "text",
            text: "An error occurred while creating the random user.",
          },
        ],
      };
    }
  },
);

server.registerResource(
  "users",
  "users://all",
  {
    description: "A resource representing all users.",
    title: "All Users",
    mimeType: "application/json",
  },
  async (uri) => {
    const users = (await import("./data/users.json", {
      with: { type: "json" },
    }).then((module) => module.default)) as unknown as Array<User>;
    return {
      contents: [
        {
          uri: uri.href,
          text: JSON.stringify(users, null, 2),
          mimeType: "application/json",
        },
      ],
    };
  },
);

server.registerResource(
  "user-details",
  new mcp.ResourceTemplate("users://{userId}/profile", {
    list: undefined,
  }),
  {
    description: "A resource representing the details of a specific user.",
    title: "User Details",
    mimeType: "application/json",
  },
  async (uri, { userId }) => {
    const users = (await import("./data/users.json", {
      with: { type: "json" },
    }).then((module) => module.default)) as unknown as Array<User>;

    const user = users.find((u) => u.id === userId);
    if (user === null) {
      return {
        contents: [
          {
            uri: uri.href,
            text: JSON.stringify({ error: "User not found" }, null, 2),
            mimeType: "application/json",
          },
        ],
      };
    }
    return {
      contents: [
        {
          uri: uri.href,
          text: JSON.stringify(user, null, 2),
          mimeType: "application/json",
        },
      ],
    };
  },
);

server.registerPrompt(
  "generate-fake-user",
  {
    description: "Generates a fake user profile based on the provided name.",
    title: "Generate Fake User",
    argsSchema: {
      name: z.string(),
    },
  },
  async (params) => {
    const { name } = params;
    return {
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Generate a fake user profile for the name: ${name}, including a random email, address, and phone number.`,
          },
        },
      ],
    };
  },
);

async function startServer() {
  const transport = new stdio.StdioServerTransport();
  await server.connect(transport);
}

startServer();
