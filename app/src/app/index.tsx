import { Redirect } from 'expo-router';
import { useAuth } from '@/lib/auth';

// "/" has no screen of its own: send people to the right place for their sign-in state.
export default function Index() {
  const { user } = useAuth();
  return <Redirect href={user ? '/home' : '/login'} />;
}
