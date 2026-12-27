// Stand-ins for phone-only modules, so the database code can run on a computer.
export const markDirty = () => {};
export const scheduleBusinessProfilePush = () => {};
export class File {}
export const Paths = { cache: '' };
export const shareAsync = async () => {};
let n = 0;
export const randomUUID = () => `id-${++n}`;
export default {};
