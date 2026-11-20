import mongoose from 'mongoose';
import { afterAll, beforeAll } from 'vitest';
import { connectDb, disconnectDb } from '../../src/db/index.js';

beforeAll(async () => {
  await connectDb(process.env.TEST_MONGODB_URI);
  await mongoose.connection.dropDatabase();
});

afterAll(async () => {
  await disconnectDb();
});
