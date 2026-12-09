import { describe, expect, it } from 'vitest';
import { ownedFileReference } from '../../supabase/functions/cleanup-deleted-content/file-reference';
const url = 'https://example.invalid';
describe('deleted upload ownership', () => {
  it('accepts owner-scoped relative uploads', () => expect(ownedFileReference('user/exam.pdf','user',url)).toEqual({bucket:'exam-files',path:'user/exam.pdf'}));
  it('accepts same-service signed URLs without treating the token as a path', () => expect(ownedFileReference(`${url}/storage/v1/object/sign/exam-files/user/exam.pdf?token=private`,'user',url)).toEqual({bucket:'exam-files',path:'user/exam.pdf'}));
  it.each(['other/exam.pdf','user/../other.pdf','user//file.pdf','https://foreign.invalid/storage/v1/object/public/exam-files/user/exam.pdf',`${url}/storage/v1/object/public/avatars/user/a.png`])('never deletes a foreign or unsafe file %s', value => expect(ownedFileReference(value,'user',url)).toBeNull());
});
