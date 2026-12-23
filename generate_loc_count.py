import os
import re

# Set path to the single folder you want to scan
TARGET_FOLDER = r'S:/Fall term/ELEC 876 - SR/New project SR/angular repos SRC/CoreSyncHub__ngx-query'

EXTENSIONS = ('.ts', '.tsx', '.js', '.jsx')

EXCLUDED_DIRS = {
    'node_modules',
    'dist',
    'build',
    'out',
    '.angular',
    '.git',
    '.svn',
    '.hg',
    '.next',
    '.nuxt',
    '.output',
    '.cache',
    '.turbo',
    '.vercel',
    '.parcel-cache',
    'vendor',
    'tmp',
    'temp',
    '__generated__',
    '__tests__',
    'e2e',
}


def count_lines(file_path):
    try:
        with open(file_path, 'r', encoding='utf-8', errors='ignore') as file:
            content = file.read()

        pattern = r""" "(?:\\.|[^"\\])*" | '(?:\\.|[^'\\])*' | `(?:\\.|[^`\\])*` | //[^\n]* | /\*[\s\S]*?\*/ """

        def remove_comment(match):
            text = match.group(0)
            return '' if text.startswith(('//', '/*')) else text

        content = re.sub(pattern, remove_comment, content, flags=re.VERBOSE)
        return sum(1 for line in content.splitlines() if line.strip())

    except (OSError, UnicodeError) as error:
        print(f'Cannot read file: {file_path} ({error})')
        return None


def is_test_file(file):
    file_lower = file.lower()
    return '.spec.' in file_lower or '.test.' in file_lower


def main():
    folder_path = os.path.abspath(TARGET_FOLDER)

    if not os.path.isdir(folder_path):
        raise FileNotFoundError(f'Folder not found: {folder_path}')

    repo_name = os.path.basename(folder_path)
    total_loc = 0
    file_count = 0

    for root, dirs, files in os.walk(folder_path):
        dirs[:] = [d for d in dirs if d.lower() not in EXCLUDED_DIRS]

        for file in files:
            if file.lower().endswith(EXTENSIONS) and not is_test_file(file):
                file_path = os.path.join(root, file)
                loc = count_lines(file_path)
                if loc is None:
                    continue

                rel_path = os.path.relpath(file_path, folder_path)
                print(f'{loc:5d} | {rel_path}')
                total_loc += loc
                file_count += 1

    print('-' * 40)
    print(f'Repo:  {repo_name}')
    print(f'Files: {file_count}')
    print(f'Total: {total_loc:,} LOC')


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print('\nExecution interrupted by user.')
    except OSError as error:
        print(f'Execution error: {error}')