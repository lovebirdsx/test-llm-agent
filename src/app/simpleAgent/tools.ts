import fs from 'node:fs';
import path from 'node:path';

import { registerSingleton } from "../../common/instantiation/extension.js";
import { ITools } from "./tools.interfase.js";

class Tools implements ITools {
    _serviceBrand: undefined;

    private currentDirectory: string = process.cwd();

    async setWorkingDirectory(path: string): Promise<void> {
        this.currentDirectory = path;
    }

    async listFiles(directory: string): Promise<string[]> {
        const fullPath = path.join(this.currentDirectory, directory);
        const files = await fs.promises.readdir(fullPath);
        return files;
    }

    async writeFile(fileName: string, content: string): Promise<void> {
        const fullPath = path.join(this.currentDirectory, fileName);
        await fs.promises.writeFile(fullPath, content, 'utf-8');
    }
}

registerSingleton(ITools, Tools, false);
