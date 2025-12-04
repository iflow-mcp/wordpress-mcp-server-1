#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import axios from 'axios';

interface WordPressError {
  message: string;
  code?: string;
}

type AxiosError = {
  response?: {
    data?: WordPressError;
  };
  message: string;
};

const isAxiosError = (error: unknown): error is AxiosError => {
  return error !== null && 
         typeof error === 'object' && 
         'message' in error &&
         (error as any).response !== undefined;
};

// Get WordPress credentials from environment variables
const DEFAULT_SITE_URL = process.env.WORDPRESS_SITE_URL || '';
const DEFAULT_USERNAME = process.env.WORDPRESS_USERNAME || '';
const DEFAULT_PASSWORD = process.env.WORDPRESS_PASSWORD || '';

const server = new Server(
  {
    name: 'wordpress-server',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

async function handleWordPressRequest(method: string, params: any): Promise<any> {
  try {
    const siteUrl = params.siteUrl || DEFAULT_SITE_URL;
    const username = params.username || DEFAULT_USERNAME;
    const password = params.password || DEFAULT_PASSWORD;

    if (!siteUrl || !username || !password) {
      throw new Error('WordPress credentials not provided in environment variables or request parameters');
    }

    const auth = Buffer.from(`${username}:${password}`).toString('base64');
    const client = axios.create({
      baseURL: `${siteUrl}/wp-json/wp/v2`,
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
    });

    switch (method) {
      case 'create_post':
        if (!params.title || !params.content) {
          throw new Error('Title and content are required for creating a post');
        }
        const createResponse = await client.post('/posts', {
          title: params.title,
          content: params.content,
          status: params.status || 'draft',
        });
        return createResponse.data;

      case 'get_posts':
        const getResponse = await client.get('/posts', {
          params: {
            per_page: params.perPage || 10,
            page: params.page || 1,
          },
        });
        return getResponse.data;

      case 'update_post':
        if (!params.postId) {
          throw new Error('Post ID is required for updating a post');
        }
        const updateData: Record<string, any> = {};
        if (params.title) updateData.title = params.title;
        if (params.content) updateData.content = params.content;
        if (params.status) updateData.status = params.status;

        const updateResponse = await client.post(
          `/posts/${params.postId}`,
          updateData
        );
        return updateResponse.data;

      default:
        throw new Error(`Unknown method: ${method}`);
    }
  } catch (error: unknown) {
    if (isAxiosError(error)) {
      throw new Error(`WordPress API error: ${
        error.response?.data?.message || error.message
      }`);
    }
    throw error;
  }
}

// List available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'create_post',
        description: 'Create a new WordPress post',
        inputSchema: {
          type: 'object',
          properties: {
            siteUrl: {
              type: 'string',
              description: 'WordPress site URL (optional if set in environment)',
            },
            username: {
              type: 'string',
              description: 'WordPress username (optional if set in environment)',
            },
            password: {
              type: 'string',
              description: 'WordPress application password (optional if set in environment)',
            },
            title: {
              type: 'string',
              description: 'Post title',
            },
            content: {
              type: 'string',
              description: 'Post content',
            },
            status: {
              type: 'string',
              enum: ['draft', 'publish', 'private'],
              description: 'Post status (default: draft)',
            },
          },
          required: ['title', 'content'],
        },
      },
      {
        name: 'get_posts',
        description: 'Retrieve WordPress posts',
        inputSchema: {
          type: 'object',
          properties: {
            siteUrl: {
              type: 'string',
              description: 'WordPress site URL (optional if set in environment)',
            },
            username: {
              type: 'string',
              description: 'WordPress username (optional if set in environment)',
            },
            password: {
              type: 'string',
              description: 'WordPress application password (optional if set in environment)',
            },
            perPage: {
              type: 'number',
              description: 'Number of posts per page (default: 10)',
            },
            page: {
              type: 'number',
              description: 'Page number (default: 1)',
            },
          },
          required: [],
        },
      },
      {
        name: 'update_post',
        description: 'Update an existing WordPress post',
        inputSchema: {
          type: 'object',
          properties: {
            siteUrl: {
              type: 'string',
              description: 'WordPress site URL (optional if set in environment)',
            },
            username: {
              type: 'string',
              description: 'WordPress username (optional if set in environment)',
            },
            password: {
              type: 'string',
              description: 'WordPress application password (optional if set in environment)',
            },
            postId: {
              type: 'number',
              description: 'ID of the post to update',
            },
            title: {
              type: 'string',
              description: 'New post title (optional)',
            },
            content: {
              type: 'string',
              description: 'New post content (optional)',
            },
            status: {
              type: 'string',
              enum: ['draft', 'publish', 'private'],
              description: 'Post status (optional)',
            },
          },
          required: ['postId'],
        },
      },
    ],
  };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    const { name, arguments: args } = request.params;
    const result = await handleWordPressRequest(name, args || {});
    
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (error) {
    return {
      content: [
        {
          type: 'text',
          text: `Error: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
      isError: true,
    };
  }
});

// Start the server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('WordPress MCP server running on stdin/stdout');
}

main().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
