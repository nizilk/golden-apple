// ============================================================
// 这里放数据存取。
// ============================================================

import { 
  joinPath,
} from "./utils.js";


const path_xhs = 'private-xhs'
export const path_media = joinPath(path_xhs, "media")


// ============================================================
// Electron 本地数据存储
// ============================================================

export const electronStorage = {

  async readText(path) {

    path = joinPath(path_xhs, path)

    return await window.electronAPI
      .readDataFile(path);

  },


  async writeText(path, text) {

    path = joinPath(path_xhs, path)

    return await window.electronAPI
      .writeDataFile(
        path,
        text
      );

  },


  async delete(path) {

    path = joinPath(path_xhs, path)

    return await window.electronAPI
      .deleteDataFile(path);

  },


  async mkdir(path) {

    path = joinPath(path_xhs, path)

    return await window.electronAPI
      .createDataDirectory(path);

  },


  async list(path) {

    path = joinPath(path_xhs, path)

    return await window.electronAPI
      .listDataDirectory(path);

  }

};



// ============================================================
// 删除内部文件夹的图片，包括自动抓取的视频封面和粘贴的post图片。
// ============================================================

function isManagedXhsMediaRef(
  ref
) {
  if (!ref) {
    return false;
  }

  const p =
    String(ref)
      .trim()
      .replace(/\\/g, "/");

  /*
   * XHS 的 file ref 只能是 media/
   * 目录中的程序生成文件名。
   *
   * 绝对路径、用户资源路径、其他路径
   * 一律不允许删除。
   */
  if (
    !p ||
    p.includes("/") ||
    p.includes("\\") ||
    p === "." ||
    p === ".."
  ) {
    return false;
  }

  return true;
}


function isManagedXhsCoverRef(ref) {

  if (typeof ref !== "string") {
    return false;
  }

  return /^video-cover-[a-z0-9-]+\.jpg$/i.test(ref);

}


export async function deleteRemovedPostMedia(
  oldPost,
  newPost
) {

  if (!oldPost) {
    return;
  }

  // --------------------------------------------------
  // 1. 清理被移除的程序托管图片
  // --------------------------------------------------

  const oldMedia = Array.isArray(oldPost.media)
    ? oldPost.media
    : [];

  const newMedia = Array.isArray(newPost.media)
    ? newPost.media
    : [];

  const newFileRefs = new Set(
    newMedia
      .filter(
        m =>
          m &&
          m.type === "file" &&
          isManagedXhsMediaRef(m.ref)
      )
      .map(m => m.ref)
  );

  for (const media of oldMedia) {

    if (
      !media ||
      media.type !== "file" ||
      !isManagedXhsMediaRef(media.ref)
    ) {
      continue;
    }

    if (newFileRefs.has(media.ref)) {
      continue;
    }

    try {

      await electronStorage.delete(
        `media/${media.ref}`
      );

    } catch (error) {

      console.warn(
        "删除更新后废弃的 XHS 图片失败：",
        media.ref,
        error
      );

    }

  }

  // --------------------------------------------------
  // 2. 清理旧视频封面
  // --------------------------------------------------

  const oldCover = oldPost.cover || null;
  const newCover = newPost.cover || null;

  if (
    oldCover &&
    oldCover !== newCover &&
    isManagedXhsCoverRef(oldCover)
  ) {

    try {

      await electronStorage.delete(
        `media/${oldCover}`
      );

    } catch (error) {

      console.warn(
        "删除旧视频封面失败：",
        oldCover,
        error
      );

    }

  }

}



// ============================================================
// disk I/O: posts stored as JSON
// ============================================================

export async function getAllPostsFromDisk(){

  const posts = [];

  try{

    const entries =
      await electronStorage.list("posts");

    for(const entry of entries){

      if(
        !entry.isFile ||
        !entry.name.toLowerCase().endsWith(".json")
      ){

        continue;

      }

      try{

        const text =
          await electronStorage.readText(
            `posts/${entry.name}`
          );

        const post =
          JSON.parse(text);

        /*
         * 兼容性保护：
         * 不主动删除任何未知字段。
         * 只给旧/缺失字段提供默认值。
         */

        if(!post.id){

          post.id =
            entry.name.replace(
              /\.json$/i,
              ""
            );

        }

        if(!Array.isArray(post.tags)){
          post.tags = [];
        }

        if(!Array.isArray(post.comments)){
          post.comments = [];
        }

        if(!Array.isArray(post.media)){
          post.media = [];
        }

        posts.push(post);

      }catch(error){

        console.error(
          `读取帖子 JSON 失败：${entry.name}`,
          error
        );

      }

    }

  }catch(error){

    console.error(
      "读取 posts 目录失败：",
      error
    );

  }

  posts.sort(
    (a,b) =>
      (b.createdAt || 0) -
      (a.createdAt || 0)
  );

  return posts;

}


export async function writePostToDisk(post){

  if(!post || !post.id){

    throw new Error(
      "无法保存帖子：缺少 post.id"
    );

  }

  /*
   * 保证基本字段存在，但不删除任何其他字段。
   */

  if(!Array.isArray(post.tags)){
    post.tags = [];
  }

  if(!Array.isArray(post.comments)){
    post.comments = [];
  }

  if(!Array.isArray(post.media)){
    post.media = [];
  }

  if(!post.createdAt){

    post.createdAt =
      Date.now();

  }

  post.updatedAt =
    Date.now();


  await electronStorage.writeText(

    `posts/${post.id}.json`,

    JSON.stringify(
      post,
      null,
      2
    )

  );

}


export async function deletePostFromDisk(post){

  if(!post || !post.id) return;

  try{
    await electronStorage.delete(
      `posts/${post.id}.json`
    );
  }catch(error){
    console.warn(
      "删除帖子 JSON 失败：",
      error
    );
  }


  /*
   * 只删除本程序自己保存到 media/
   * 的媒体文件。
   *
   * type === "asset" 的资源永远不能删除，
   * 因为它属于用户自己的资源文件夹。
   */

  for(
    const m of (post.media || [])
  ){
    if(
      m &&
      m.type === "file" &&
      m.ref
    ){
      try{
        await electronStorage.delete(
          `media/${m.ref}`
        );
      }catch(error){
        console.warn(
          "删除本地媒体失败：",
          m.ref,
          error
        );
      }
    }
  
    // 删除程序生成的视频封面
    // 不删除视频原文件

    if (
      post.cover &&
      isManagedXhsCoverRef(post.cover)
    ) {
      try {
        await electronStorage.delete(
          `media/${post.cover}`
        );
      } catch (error) {

        console.warn(
          "删除 Post 视频封面失败：",
          post.cover,
          error
        );
      }
    }
  }
}


export async function writeMediaFile(
  filename,
  blob
){

  await window.electronAPI.writeDataBinary(
    joinPath(path_media, filename),
    blob
  );

}


