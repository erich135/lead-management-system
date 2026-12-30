import { createContext, useContext } from 'react';
import type { Job } from '../lib/api';

// The editor is mounted independently in All Jobs, Diary, Reports and the dashboard.
export const BookingAllocationContext = createContext<((job: Job, ids: string[]) => void) | undefined>(undefined);
export const useBookingAllocation = () => useContext(BookingAllocationContext);
