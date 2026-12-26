import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();
crons.interval('forget photos after a day', { hours: 1 }, internal.drawers.forgetPhotos, {});
export default crons;
