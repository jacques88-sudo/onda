import { useQueryClient } from "@tanstack/react-query";
import { FileMusic, FolderOpen, FolderSearch, Loader2, Plus } from "lucide-react";
import { useRef, type ChangeEvent } from "react";
import { toast } from "sonner";

import { Button, type ButtonProps } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { canPickFolder, pickFolder, rememberFolder, useFolder } from "@/lib/folder";
import { isAudioFile } from "@/lib/import";
import { isNative } from "@/lib/native";
import { runFolderSync, runImport, useImportBusy } from "@/lib/import-run";

export function ImportButton({
  label = "Aggiungi brani",
  iconOnly = false,
  ...props
}: { label?: string; iconOnly?: boolean } & Pick<ButtonProps, "variant" | "size" | "className">) {
  const input = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const busy = useImportBusy();
  const saved = useFolder().name;
  const canPick = canPickFolder();
  const canFolder = !isNative && "webkitdirectory" in HTMLInputElement.prototype;
  const queryClient = useQueryClient();

  async function chooseFolder() {
    let dir: Awaited<ReturnType<typeof pickFolder>>;
    try {
      dir = await pickFolder();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast.error("Qui non posso aprire le cartelle", {
        description:
          "Il browser non me lo permette: apri Onda in Chrome e riprova, oppure aggiungi singoli brani.",
        duration: 9000,
      });
      return;
    }
    await rememberFolder(dir);
    await runFolderSync(queryClient);
  }

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    void runImport(files, queryClient);
  }

  /** A folder also holds covers, playlists and notes: only its music is added. */
  function onFolder(event: ChangeEvent<HTMLInputElement>) {
    const picked = [...(event.target.files ?? [])];
    event.target.value = "";
    if (picked.length === 0) return;
    const files = picked.filter(isAudioFile).sort((a, b) =>
      (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, "it", {
        numeric: true,
      }),
    );
    if (files.length === 0) {
      toast.error("Nessun brano in questa cartella", {
        description: "Non ho trovato file musicali, nemmeno nelle sottocartelle.",
      });
      return;
    }
    void runImport(files, queryClient);
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="audio/*,.mp3,.m4a,.aac,.flac,.wav,.ogg,.opus"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="import-files"
        onChange={onChange}
      />
      <input
        ref={folder}
        type="file"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="import-folder"
        onChange={onFolder}
        {...{ webkitdirectory: "" }}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            disabled={busy}
            {...(iconOnly ? { "aria-label": label } : {})}
            {...props}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Plus />}
            {!iconOnly && label}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-60">
          {saved && (
            <DropdownMenuItem className="min-h-11" onSelect={() => void runFolderSync(queryClient)}>
              <FolderSearch /> Aggiorna da «{saved}»
            </DropdownMenuItem>
          )}
          {canPick ? (
            <DropdownMenuItem className="min-h-11" onSelect={() => void chooseFolder()}>
              <FolderOpen />{" "}
              {saved ? "Cambia cartella della musica" : "Scegli la cartella della musica"}
            </DropdownMenuItem>
          ) : (
            canFolder && (
              <DropdownMenuItem className="min-h-11" onSelect={() => folder.current?.click()}>
                <FolderOpen /> Una cartella intera
              </DropdownMenuItem>
            )
          )}
          <DropdownMenuItem className="min-h-11" onSelect={() => input.current?.click()}>
            <FileMusic /> Singoli brani
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
