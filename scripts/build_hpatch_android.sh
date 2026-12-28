#!/usr/bin/env bash
set -euo pipefail

# Builds sisong/HDiffPatch (libhpatchz.so) for Android ABIs using Android NDK
# and fetches Linux x86_64 hdiffz/hpatchz CLI tools into a cache directory.
#
# Usage:
#   bash scripts/build_hpatch_android.sh
#
# Outputs:
#   - app/src/main/jniLibs/<abi>/libhpatchz.so   (arm64-v8a, armeabi-v7a, x86_64)
#   - .hdiffpatch-cache/bin/{hdiffz,hpatchz}

HDFF_VERSION="${HDFF_VERSION:-v5.1.3}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CACHE_DIR="${REPO_ROOT}/.hdiffpatch-cache"
CACHE_JNI_DIR="${CACHE_DIR}/jniLibs"
CACHE_BIN_DIR="${CACHE_DIR}/bin"
OUT_JNI_DIR="${REPO_ROOT}/app/src/main/jniLibs"
WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/hdiffpatch-build.XXXXXX")"
ABIS="arm64-v8a armeabi-v7a x86_64"
TARGET_SYMBOL="Java_com_github_sisong_HPatch_patch"

cleanup() {
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

mkdir -p "$CACHE_JNI_DIR" "$CACHE_BIN_DIR" "$OUT_JNI_DIR"

log() {
  echo "[hdiffpatch] $*"
}

has_cached_libs() {
  local abi
  for abi in $ABIS; do
    if [ ! -s "${CACHE_JNI_DIR}/${abi}/libhpatchz.so" ]; then
      return 1
    fi
  done
  return 0
}

find_nm_tool() {
  local ndk_dir="$1"
  local found=""
  if [ -n "$ndk_dir" ] && [ -d "$ndk_dir/toolchains/llvm/prebuilt" ]; then
    found="$(find "$ndk_dir/toolchains/llvm/prebuilt" -type f -name llvm-nm 2>/dev/null | head -n 1 || true)"
  fi
  if [ -n "$found" ] && [ -x "$found" ]; then
    echo "$found"
  elif command -v nm >/dev/null 2>&1; then
    command -v nm
  else
    echo ""
  fi
}

verify_so_symbol() {
  local so_path="$1"
  local nm_tool="$2"
  if [ ! -s "$so_path" ]; then
    log "ERROR: missing or empty ${so_path}"
    return 1
  fi
  if [ -n "$nm_tool" ]; then
    if ! "$nm_tool" -D --defined-only "$so_path" 2>/dev/null | grep -q "$TARGET_SYMBOL"; then
      log "ERROR: ${so_path} does not export ${TARGET_SYMBOL}"
      return 1
    fi
  fi
  return 0
}

find_ndk_dir() {
  if [ -n "${ANDROID_NDK_LATEST_HOME:-}" ] && [ -x "${ANDROID_NDK_LATEST_HOME}/ndk-build" ]; then
    echo "$ANDROID_NDK_LATEST_HOME"
    return 0
  fi
  if [ -n "${ANDROID_NDK_HOME:-}" ] && [ -x "${ANDROID_NDK_HOME}/ndk-build" ]; then
    echo "$ANDROID_NDK_HOME"
    return 0
  fi
  if [ -n "${ANDROID_NDK_ROOT:-}" ] && [ -x "${ANDROID_NDK_ROOT}/ndk-build" ]; then
    echo "$ANDROID_NDK_ROOT"
    return 0
  fi
  local sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}"
  if [ -d "${sdk}/ndk" ]; then
    local latest
    latest="$(find "${sdk}/ndk" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sort -V | tail -n 1 || true)"
    if [ -n "$latest" ] && [ -x "${latest}/ndk-build" ]; then
      echo "$latest"
      return 0
    fi
  fi
  return 1
}

fetch_linux_tools() {
  if [ -x "${CACHE_BIN_DIR}/hdiffz" ] && [ -x "${CACHE_BIN_DIR}/hpatchz" ]; then
    log "Using cached Linux hdiffz/hpatchz tools."
    return 0
  fi

  local zip_path="${WORK_DIR}/hdiffpatch_linux64.zip"
  local extract_dir="${WORK_DIR}/linux_bin"
  mkdir -p "$extract_dir"

  local primary_url="https://github.com/sisong/HDiffPatch/releases/download/${HDFF_VERSION}/hdiffpatch_${HDFF_VERSION}_bin_linux64.zip"
  log "Downloading Linux tools from ${primary_url}"
  if ! curl -fsSL --retry 3 --connect-timeout 15 -o "$zip_path" "$primary_url"; then
    log "Primary URL failed; querying GitHub API for latest linux64 archive..."
    local fallback_url
    fallback_url="$(curl -fsSL https://api.github.com/repos/sisong/HDiffPatch/releases/latest \
      | python3 -c 'import json,sys; d=json.load(sys.stdin); print(next((a["browser_download_url"] for a in d.get("assets",[]) if "linux64" in a.get("name","").lower() and a.get("name","").lower().endswith(".zip")), ""))')"
    if [ -z "$fallback_url" ]; then
      log "ERROR: Could not locate Linux hdiffz/hpatchz release archive."
      return 1
    fi
    log "Downloading fallback archive ${fallback_url}"
    curl -fsSL --retry 3 --connect-timeout 15 -o "$zip_path" "$fallback_url"
  fi

  unzip -q -o "$zip_path" -d "$extract_dir"
  local hdiffz_bin hpatchz_bin
  hdiffz_bin="$(find "$extract_dir" -type f -name hdiffz | head -n 1 || true)"
  hpatchz_bin="$(find "$extract_dir" -type f -name hpatchz | head -n 1 || true)"
  if [ -z "$hdiffz_bin" ] || [ -z "$hpatchz_bin" ]; then
    log "ERROR: hdiffz/hpatchz binaries not found in archive."
    return 1
  fi

  cp "$hdiffz_bin" "${CACHE_BIN_DIR}/hdiffz"
  cp "$hpatchz_bin" "${CACHE_BIN_DIR}/hpatchz"
  chmod +x "${CACHE_BIN_DIR}/hdiffz" "${CACHE_BIN_DIR}/hpatchz"
  log "Installed hdiffz and hpatchz into ${CACHE_BIN_DIR}"
}

build_android_libs() {
  if has_cached_libs; then
    log "Using cached libhpatchz.so libraries."
    for abi in $ABIS; do
      mkdir -p "${OUT_JNI_DIR}/${abi}"
      cp "${CACHE_JNI_DIR}/${abi}/libhpatchz.so" "${OUT_JNI_DIR}/${abi}/libhpatchz.so"
    done
    return 0
  fi

  local ndk_dir
  if ! ndk_dir="$(find_ndk_dir)"; then
    log "ERROR: Android NDK (ndk-build) not found."
    return 1
  fi
  local ndk_build="${ndk_dir}/ndk-build"
  local nm_tool
  nm_tool="$(find_nm_tool "$ndk_dir")"
  log "Using Android NDK at ${ndk_dir}"

  local src_root="${WORK_DIR}/HDiffPatch"
  log "Cloning sisong/HDiffPatch (${HDFF_VERSION})..."
  if ! git clone --depth 1 --branch "$HDFF_VERSION" https://github.com/sisong/HDiffPatch.git "$src_root" 2>/dev/null; then
    log "Tag ${HDFF_VERSION} clone failed; cloning default branch..."
    git clone --depth 1 https://github.com/sisong/HDiffPatch.git "$src_root"
  fi

  # Shallow-clone zlib next to HDiffPatch if upstream Android.mk expects ../zlib
  local jni_mk_dir="${src_root}/builds/android_ndk_jni_mk"
  local built_ok=0

  if [ -f "${jni_mk_dir}/Android.mk" ] && [ -f "${jni_mk_dir}/Application.mk" ]; then
    if grep -q "zlib" "${jni_mk_dir}/Android.mk" && [ ! -d "${WORK_DIR}/zlib" ]; then
      log "Cloning madler/zlib for upstream Android.mk..."
      git clone --depth 1 https://github.com/madler/zlib.git "${WORK_DIR}/zlib" || true
    fi

    log "Attempting build with upstream builds/android_ndk_jni_mk/Android.mk (zlib-only)..."
    if "$ndk_build" \
      -C "$jni_mk_dir" \
      NDK_PROJECT_PATH="$jni_mk_dir" \
      APP_BUILD_SCRIPT="${jni_mk_dir}/Android.mk" \
      NDK_APPLICATION_MK="${jni_mk_dir}/Application.mk" \
      NDK_LIBS_OUT="${WORK_DIR}/libs_upstream" \
      NDK_OUT="${WORK_DIR}/obj_upstream" \
      APP_ABI="$ABIS" \
      APP_PLATFORM=android-24 \
      APP_LDFLAGS="-Wl,-z,max-page-size=16384" \
      ZLIB=1 \
      BZIP2=0 \
      LZMA=0 \
      ZSTD=0 \
      VCDIFF=0 \
      BSDIFF=0 \
      MD5=0 \
      SHA1=0 \
      CRC=0; then
      local all_valid=1
      for abi in $ABIS; do
        if ! verify_so_symbol "${WORK_DIR}/libs_upstream/${abi}/libhpatchz.so" "$nm_tool"; then
          all_valid=0
          break
        fi
      done
      if [ "$all_valid" -eq 1 ]; then
        for abi in $ABIS; do
          mkdir -p "${CACHE_JNI_DIR}/${abi}" "${OUT_JNI_DIR}/${abi}"
          cp "${WORK_DIR}/libs_upstream/${abi}/libhpatchz.so" "${CACHE_JNI_DIR}/${abi}/libhpatchz.so"
          cp "${WORK_DIR}/libs_upstream/${abi}/libhpatchz.so" "${OUT_JNI_DIR}/${abi}/libhpatchz.so"
        done
        built_ok=1
        log "Upstream Android.mk build succeeded and verified!"
      fi
    fi
  fi

  if [ "$built_ok" -eq 0 ]; then
    log "Falling back to standalone zlib-linked Android.mk..."
    local custom_dir="${WORK_DIR}/custom_jni"
    mkdir -p "$custom_dir"

    cat > "${custom_dir}/hpatch_jni_shim.c" <<'EOF'
#include <jni.h>
#include <stdlib.h>
#include <stdint.h>
#include "libHDiffPatch/HPatch/patch.h"
#include "file_for_patch.h"

#ifndef _CompressPlugin_zlib
#define _CompressPlugin_zlib
#endif
#include "decompress_plugin_demo.h"

static hpatch_TDecompress* select_decompress_plugin(const char* compressType) {
    if (compressType == NULL || compressType[0] == '\0') {
        return NULL;
    }
    if (zlibDecompressPlugin.is_can_open(compressType)) {
        return &zlibDecompressPlugin;
    }
    return NULL;
}

static int apply_patch_file(
    const char* oldFileName,
    const char* diffFileName,
    const char* outNewFileName,
    size_t cacheMemory
) {
    hpatch_TFileStreamInput oldData;
    hpatch_TFileStreamInput diffData;
    hpatch_TFileStreamOutput newData;
    hpatch_compressedDiffInfo diffInfo;
    hpatch_TDecompress* decompressPlugin = NULL;
    hpatch_TStreamInput* pOldStream = NULL;
    hpatch_BOOL patchOk = hpatch_FALSE;
    int result = 0;

    hpatch_TFileStreamInput_init(&oldData);
    hpatch_TFileStreamInput_init(&diffData);
    hpatch_TFileStreamOutput_init(&newData);

    if (!hpatch_TFileStreamInput_open(&diffData, diffFileName)) {
        result = 1;
        goto cleanup;
    }
    if (!getCompressedDiffInfo(&diffInfo, &diffData.base)) {
        result = 2;
        goto cleanup;
    }
    decompressPlugin = select_decompress_plugin(diffInfo.compressType);
    if (diffInfo.compressType[0] != '\0' && decompressPlugin == NULL) {
        result = 3;
        goto cleanup;
    }

    if (oldFileName != NULL && oldFileName[0] != '\0') {
        if (!hpatch_TFileStreamInput_open(&oldData, oldFileName)) {
            result = 4;
            goto cleanup;
        }
        pOldStream = &oldData.base;
    }
    if (pOldStream == NULL || pOldStream->streamSize != diffInfo.oldDataSize) {
        result = 5;
        goto cleanup;
    }

    if (!hpatch_TFileStreamOutput_open(&newData, outNewFileName, diffInfo.newDataSize)) {
        result = 6;
        goto cleanup;
    }
    if (cacheMemory < (256 * 1024)) {
        cacheMemory = 256 * 1024;
    }
    unsigned char* temp_cache = (unsigned char*)malloc(cacheMemory);
    if (temp_cache == NULL) {
        result = 9;
        goto cleanup;
    }

    patchOk = patch_decompress_with_cache(
        &newData.base,
        pOldStream,
        &diffData.base,
        decompressPlugin,
        temp_cache,
        temp_cache + cacheMemory
    );
    free(temp_cache);
    if (!patchOk) {
        result = 7;
        goto cleanup;
    }

cleanup:
    if (!hpatch_TFileStreamOutput_close(&newData) && result == 0) {
        result = 8;
    }
    hpatch_TFileStreamInput_close(&diffData);
    hpatch_TFileStreamInput_close(&oldData);
    return result;
}

JNIEXPORT jint JNICALL
Java_com_github_sisong_HPatch_patch(
    JNIEnv* env,
    jclass clazz,
    jstring oldFileName,
    jstring diffFileName,
    jstring outNewFileName,
    jlong cacheMemory
) {
    (void)clazz;
    if (oldFileName == NULL || diffFileName == NULL || outNewFileName == NULL) {
        return -10;
    }
    const char* cOld = (*env)->GetStringUTFChars(env, oldFileName, NULL);
    const char* cDiff = (*env)->GetStringUTFChars(env, diffFileName, NULL);
    const char* cOut = (*env)->GetStringUTFChars(env, outNewFileName, NULL);
    if (cOld == NULL || cDiff == NULL || cOut == NULL) {
        if (cOld != NULL) (*env)->ReleaseStringUTFChars(env, oldFileName, cOld);
        if (cDiff != NULL) (*env)->ReleaseStringUTFChars(env, diffFileName, cDiff);
        if (cOut != NULL) (*env)->ReleaseStringUTFChars(env, outNewFileName, cOut);
        return -11;
    }

    size_t mem = (cacheMemory > 0) ? (size_t)cacheMemory : (8 * 1024 * 1024);
    int rc = apply_patch_file(cOld, cDiff, cOut, mem);

    (*env)->ReleaseStringUTFChars(env, oldFileName, cOld);
    (*env)->ReleaseStringUTFChars(env, diffFileName, cDiff);
    (*env)->ReleaseStringUTFChars(env, outNewFileName, cOut);
    return (jint)rc;
}
EOF

    cat > "${custom_dir}/Android.mk" <<EOF
LOCAL_PATH := ${custom_dir}
HDIFF_ROOT := ${src_root}

include \$(CLEAR_VARS)
LOCAL_MODULE := hpatchz
LOCAL_SRC_FILES := \\
  hpatch_jni_shim.c \\
  \$(HDIFF_ROOT)/libHDiffPatch/HPatch/patch.c \\
  \$(HDIFF_ROOT)/file_for_patch.c
LOCAL_C_INCLUDES := \$(HDIFF_ROOT)
LOCAL_CFLAGS := -O3 -D_LARGEFILE64_SOURCE -D_FILE_OFFSET_BITS=64 -D_IS_USED_MULTITHREAD=0 -D_CompressPlugin_zlib -D_IS_NEED_DIR_DIFF_PATCH=0
LOCAL_LDLIBS := -lz -llog
LOCAL_LDFLAGS := -Wl,-z,max-page-size=16384
include \$(BUILD_SHARED_LIBRARY)
EOF

    cat > "${custom_dir}/Application.mk" <<EOF
APP_ABI := ${ABIS}
APP_PLATFORM := android-24
APP_OPTIM := release
EOF

    "$ndk_build" \
      NDK_PROJECT_PATH="$custom_dir" \
      APP_BUILD_SCRIPT="${custom_dir}/Android.mk" \
      NDK_APPLICATION_MK="${custom_dir}/Application.mk" \
      NDK_LIBS_OUT="${WORK_DIR}/libs_custom" \
      NDK_OUT="${WORK_DIR}/obj_custom"

    for abi in $ABIS; do
      verify_so_symbol "${WORK_DIR}/libs_custom/${abi}/libhpatchz.so" "$nm_tool"
      mkdir -p "${CACHE_JNI_DIR}/${abi}" "${OUT_JNI_DIR}/${abi}"
      cp "${WORK_DIR}/libs_custom/${abi}/libhpatchz.so" "${CACHE_JNI_DIR}/${abi}/libhpatchz.so"
      cp "${WORK_DIR}/libs_custom/${abi}/libhpatchz.so" "${OUT_JNI_DIR}/${abi}/libhpatchz.so"
    done
    log "Standalone zlib-linked Android.mk build succeeded and verified!"
  fi
}

main() {
  local ok=1
  if ! fetch_linux_tools; then
    log "WARNING: Linux hdiffz/hpatchz unavailable; delta generation will be skipped."
    ok=0
  fi
  if ! build_android_libs; then
    log "WARNING: libhpatchz.so build failed; cleaning ${OUT_JNI_DIR} so APK falls back to full updates."
    rm -rf "$OUT_JNI_DIR"
    rm -rf "$CACHE_JNI_DIR"
    ok=0
  fi

  if [ "$ok" -eq 1 ]; then
    log "Ready! Bundled ABIs:"
    ls -lh "${OUT_JNI_DIR}"/*/libhpatchz.so || true
    log "CLI tools:"
    ls -lh "${CACHE_BIN_DIR}/" || true
  else
    exit 1
  fi
}

main "$@"
