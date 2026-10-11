import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import session from 'express-session';
import mongoose from 'mongoose';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import test from 'node:test';
import User from '../src/models/User.js';
import profileRouter from '../src/routes/profileRoutes.js';

test('normal student profiles omit advisor data and normal student saves remove stored assignments', async (t) => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    const advisor = await User.create({
      fullName: 'Advisor One',
      email: 'advisor.one@guc.edu.eg',
      passwordHash: 'private',
      role: 'advisor',
    });
    const normalStudent = await User.create({
      fullName: 'Normal Student',
      email: 'normal.student@student.guc.edu.eg',
      passwordHash: 'private',
      role: 'normal_student',
      studentProfile: { studentId: '01-1001' },
    });
    const advisingStudent = await User.create({
      fullName: 'Advising Student',
      email: 'advising.student@student.guc.edu.eg',
      passwordHash: 'private',
      role: 'advising_student',
      studentProfile: { studentId: '04-1001', assignedAdvisor: advisor._id },
    });

    await User.collection.updateOne(
      { _id: normalStudent._id },
      { $set: { 'studentProfile.assignedAdvisor': advisor._id } },
    );

    const app = express();
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (request, response) => {
      request.session.userId = request.params.id;
      response.sendStatus(204);
    });
    app.use('/api/profile', profileRouter);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;

    async function getProfile(user) {
      const sessionResponse = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      const cookie = sessionResponse.headers.get('set-cookie').split(';')[0];
      const response = await fetch(`${base}/api/profile/me`, { headers: { Cookie: cookie } });
      return (await response.json()).profile;
    }

    const normalProfile = await getProfile(normalStudent);
    assert.equal(normalProfile.role, 'normal_student');
    assert.equal(Object.hasOwn(normalProfile, 'assignedAdvisor'), false);

    const advisingProfile = await getProfile(advisingStudent);
    assert.equal(advisingProfile.assignedAdvisor.fullName, advisor.fullName);

    const legacyNormalStudent = await User.findById(normalStudent._id);
    await legacyNormalStudent.save();
    const cleanedNormalStudent = await User.collection.findOne({ _id: normalStudent._id });
    assert.equal(cleanedNormalStudent.studentProfile.assignedAdvisor, undefined);
  } finally {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    await dropTestDatabase(databaseName);
  }
});
