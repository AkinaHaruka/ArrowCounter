import { fetchCurrentUser } from './services/auth';
import { UserProfile } from './types/user';
import { ensureLoggedIn, getCachedUser } from './utils/auth';

export interface IAppOption {
  globalData: {
    user: UserProfile | null;
    ready: boolean;
  };
  refreshUser: () => Promise<UserProfile>;
}

App<IAppOption>({
  globalData: {
    user: getCachedUser(),
    ready: false,
  },

  async onLaunch() {
    try {
      const user = await ensureLoggedIn();
      this.globalData.user = user;
      this.globalData.ready = true;
      // 静默拉取最新角色与资料（例如教师权限在 Django Admin 刚被授予）
      fetchCurrentUser()
        .then((latest) => {
          this.globalData.user = latest;
        })
        .catch(() => {});
    } catch (err) {
      console.warn('Silent login failed on launch:', err);
      this.globalData.ready = true;
    }
  },

  async refreshUser(): Promise<UserProfile> {
    await ensureLoggedIn();
    const latest = await fetchCurrentUser();
    this.globalData.user = latest;
    return latest;
  },
});
