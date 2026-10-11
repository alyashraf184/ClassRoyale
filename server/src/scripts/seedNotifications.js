import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import Notification from '../models/Notification.js';
import User from '../models/User.js';

const demoNotifications = [
  {
    email: 'normal.student@student.guc.edu.eg',
    items: [
      { title: 'Welcome to ClassRoyale', message: 'Your advising account is ready to use.', isRead: true },
      { title: 'Schedule review pending', message: 'Your proposed schedule is waiting for advisor review.', isRead: false },
      { title: 'Profile details available', message: 'Your current academic profile is available to view.', isRead: false },
    ],
  },
  {
    email: 'advising.student@student.guc.edu.eg',
    items: [
      { title: 'Welcome to ClassRoyale', message: 'Your advising account is ready to use.', isRead: true },
      { title: 'Advisor review requested', message: 'Your schedule is ready for an advising review.', isRead: false },
      { title: 'Profile details available', message: 'Your current academic profile is available to view.', isRead: false },
    ],
  },
  {
    email: 'test.advisor@guc.edu.eg',
    items: [
      { title: 'Welcome to ClassRoyale', message: 'Your advisor account is ready to use.', isRead: true },
      { title: 'Student schedule needs review', message: 'A student schedule is waiting for your review.', isRead: false },
      { title: 'Advising period update', message: 'Review your assigned advising activities.', isRead: false },
    ],
  },
  {
    email: 'test.coordinator@guc.edu.eg',
    items: [
      { title: 'Welcome to ClassRoyale', message: 'Your coordinator account is ready to use.', isRead: true },
      { title: 'Schedule review pending', message: 'A schedule is waiting for coordinator follow-up.', isRead: false },
      { title: 'Advising period update', message: 'Review the current advising activity.', isRead: false },
    ],
  },
  {
    email: 'test.administrator@guc.edu.eg',
    items: [
      { title: 'Welcome to ClassRoyale', message: 'Your administrator account is ready to use.', isRead: true },
      { title: 'System activity update', message: 'There is new activity in the advising portal.', isRead: false },
      { title: 'Advising period update', message: 'Review the current advising activity.', isRead: false },
    ],
  },
];

async function seedNotifications() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo notifications cannot be seeded in production.');
  }
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');

  await mongoose.connect(process.env.MONGODB_URI);

  try {
    let notificationCount = 0;

    for (const demoAccount of demoNotifications) {
      const user = await User.findOne({ email: demoAccount.email, isActive: true }).select('_id');
      if (!user) continue;

      for (const item of demoAccount.items) {
        const result = await Notification.updateOne(
          { userId: user._id, title: item.title },
          {
            $setOnInsert: {
              userId: user._id,
              ...item,
            },
          },
          { upsert: true, runValidators: true },
        );
        notificationCount += result.upsertedCount;
      }
    }

    console.log(`Created ${notificationCount} demo notification(s); existing read states were preserved.`);
  } finally {
    await mongoose.disconnect();
  }
}

seedNotifications().catch((error) => {
  console.error('Unable to seed demo notifications:', error.message);
  process.exitCode = 1;
});