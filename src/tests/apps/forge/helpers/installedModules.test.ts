import { describe, expect, test } from '@jest/globals';
import { groupModuleFiles } from '@apps/forge/helpers/installedModules';

describe('groupModuleFiles', () => {
  test('puts the archives of one module together', () => {
    expect(groupModuleFiles([
      'modules/001ebo_s.rim', 'modules/001ebo.rim', 'modules\\001ebo_dlg.erf', 'modules/001EBO.mod', 'modules/readme.txt',
    ])).toEqual([
      { file: '001EBO.mod', companions: [] },
      { file: '001ebo.rim', companions: ['001ebo_s.rim', '001ebo_dlg.erf'] },
    ].sort((a, b) => a.file.localeCompare(b.file)));
  });

  test('lists a second archive by itself when its module is missing', () => {
    expect(groupModuleFiles(['modules/tar_m02aa_s.rim'])).toEqual([{ file: 'tar_m02aa_s.rim', companions: [] }]);
  });
});
