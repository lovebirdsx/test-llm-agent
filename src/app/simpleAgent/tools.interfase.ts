import { createDecorator } from '../../common/instantiation/instantiation.js';

export interface ITools {
    _serviceBrand: undefined;

    setWorkingDirectory(path: string): Promise<void>;
    listFiles(directory: string): Promise<string[]>;
    writeFile(fileName: string, content: string): Promise<void>;
}

export const ITools = createDecorator<ITools>('ITools');
