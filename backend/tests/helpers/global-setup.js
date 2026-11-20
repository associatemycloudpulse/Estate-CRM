import { MongoMemoryServer } from 'mongodb-memory-server';

let server;

export async function setup() {
  server = await MongoMemoryServer.create();
  process.env.TEST_MONGODB_URI = server.getUri('estate_crm_test');
}

export async function teardown() {
  await server?.stop();
}
