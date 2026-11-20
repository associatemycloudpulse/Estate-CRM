import mongoose from 'mongoose';
import { env } from '../config/env.js';

let memoryServer;

export async function connectDb(uri = env.mongodbUri) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  return mongoose.connection;
}

/** Ephemeral Mongo for local verify when real Mongo is not installed. */
export async function connectMemoryDb() {
  const { MongoMemoryServer } = await import('mongodb-memory-server');
  memoryServer = await MongoMemoryServer.create();
  const uri = memoryServer.getUri('estate_crm');
  await connectDb(uri);
  return { connection: mongoose.connection, uri };
}

export async function disconnectDb() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}
