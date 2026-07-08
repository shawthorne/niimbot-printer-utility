<script lang="ts">
  import AppModal from "$/components/basic/AppModal.svelte";
  import MdIcon from "$/components/basic/MdIcon.svelte";
  import { printImageFiles } from "$/utils/batch_image_print";
  import { FileUtils } from "$/utils/file_utils";
  import { tr } from "$/utils/i18n";
  import { Toasts } from "$/utils/toasts";
  import type { LabelProps } from "$/types";
  import { appConfig, connectionState, printerClient, printerMeta, refreshRfidInfo } from "$/stores";

  interface Props {
    labelProps: LabelProps;
    show: boolean;
  }

  let { labelProps, show = $bindable() }: Props = $props();

  let files = $state<File[]>([]);
  let printState = $state<"idle" | "printing">("idle");
  let currentIndex = $state<number>(0);
  let printProgress = $state<number>(0);
  let error = $state<string>("");

  let modalRef = $state<AppModal>();

  const pickFolder = async () => {
    files = await FileUtils.pickImageFilesAsync(true);
  };

  const pickFiles = async () => {
    files = await FileUtils.pickImageFilesAsync(false);
  };

  const clearFiles = () => {
    if (printState === "printing") {
      return;
    }
    files = [];
    error = "";
  };

  const onModalClose = () => {
    if (printState === "printing") {
      return;
    }
    files = [];
    error = "";
    currentIndex = 0;
    printProgress = 0;
  };

  const onPrint = async () => {
    if (files.length === 0 || $connectionState !== "connected") {
      return;
    }

    printState = "printing";
    error = "";
    currentIndex = 0;
    printProgress = 0;

    try {
      await printImageFiles(files, labelProps, $printerClient, $printerMeta, $appConfig.pageDelay ?? 0, {
        onImageStart: (index) => {
          currentIndex = index;
          printProgress = 0;
        },
        onImageProgress: (progress) => {
          printProgress = progress;
        },
      });

      refreshRfidInfo();
      modalRef!.hide();
    } catch (e) {
      error = `${e}`;
      Toasts.error(e);
    } finally {
      printState = "idle";
      printProgress = 0;
    }
  };
</script>

{#if show}
  <AppModal title={$tr("editor.batch_print.title")} onClose={onModalClose} bind:show bind:this={modalRef}>
    <p class="text-body-secondary">{$tr("editor.batch_print.help")}</p>

    <div class="d-flex flex-wrap gap-2 mb-3">
      <button class="btn btn-sm btn-secondary" disabled={printState === "printing"} onclick={pickFolder}>
        <MdIcon icon="folder_open" />
        {$tr("editor.batch_print.pick_folder")}
      </button>
      <button class="btn btn-sm btn-secondary" disabled={printState === "printing"} onclick={pickFiles}>
        <MdIcon icon="image" />
        {$tr("editor.batch_print.pick_files")}
      </button>
      {#if files.length > 0}
        <button class="btn btn-sm btn-outline-secondary" disabled={printState === "printing"} onclick={clearFiles}>
          <MdIcon icon="clear" />
          {$tr("editor.batch_print.clear")}
        </button>
      {/if}
    </div>

    {#if files.length > 0}
      <div class="mb-3">
        {$tr("editor.batch_print.selected")} <strong>{files.length}</strong>
      </div>

      <ul class="list-unstyled small text-body-secondary batch-file-list mb-3">
        {#each files.slice(0, 8) as file (file.name + file.size)}
          <li>{file.name}</li>
        {/each}
        {#if files.length > 8}
          <li>{$tr("editor.batch_print.and_more")} {files.length - 8}</li>
        {/if}
      </ul>
    {/if}

    {#if printState === "printing"}
      <div class="mb-2">
        {$tr("editor.batch_print.image")} {currentIndex + 1} / {files.length}
      </div>
      <div class="progress mb-3" role="progressbar">
        <div class="progress-bar" style="width: {printProgress}%">{printProgress}%</div>
      </div>
    {/if}

    {#if error}
      <div class="alert alert-danger" role="alert">{error}</div>
    {/if}

    {#snippet footer()}
      <button class="btn btn-secondary" data-bs-dismiss="modal" disabled={printState === "printing"}>
        {$tr("editor.batch_print.cancel")}
      </button>
      <button
        class="btn btn-primary"
        disabled={files.length === 0 || printState === "printing" || $connectionState !== "connected"}
        onclick={onPrint}>
        <MdIcon icon="print" />
        {$tr("editor.batch_print.start")}
      </button>
    {/snippet}
  </AppModal>
{/if}

<style>
  .batch-file-list {
    max-height: 10rem;
    overflow: auto;
  }
</style>
